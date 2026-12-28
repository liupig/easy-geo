import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { server } from '../src/server.ts'
import { blank, catalog, specFor, resolved, type Draft, type Platform } from '../src/shared.ts'
import { StepError } from '../src/platforms/tools.ts'
import { launch } from '../src/browser.ts'

const targets: Platform[] = ['douyin', 'xiaohongshu', 'bilibili', 'kuaishou']
const video: Draft = {
  ...blank('video'),
  platforms: targets,
  brief: '日落剪影，氛围柔和。',
  title: '共用标题',
}
function harness(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'easy-geo-ai-'))
  const delivered: Draft[] = []
  const service = server(dir, 17493, {
    verify: async (_, s) => s,
    login: async () => 'test-session',
    close: async () => {},
    async publish(id, session, d, files, send) {
      delivered.push(d)
      if (id === 'kuaishou' && delivered.filter((x) => x.platforms.includes(id)).length === 1)
        throw new StepError('模拟失败')
      send()
      return session
    },
  })
  const { app, store, queue } = service
  t.after(async () => {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  })
  for (const p of targets) store.setAccount(p, 'connected', '', 'test-session')
  const id = randomUUID()
  store.addMedia({ id, kind: 'video', name: 'local-secret.mp4', size: 10 }, '.mp4')
  writeFileSync(store.file(id), 'test-media')
  const api = (
    path: string,
    payload?: object,
    method: 'GET' | 'POST' | 'PUT' = payload ? 'POST' : 'GET',
  ) =>
    app.inject({
      url: '/api/' + path,
      method,
      payload,
      headers: {
        host: '127.0.0.1:17493',
        authorization: 'Bearer ' + readFileSync(join(dir, 'api-token'), 'utf8'),
        'idempotency-key': randomUUID(),
      },
    })
  service.start()
  const settle = async () => {
    while (queue.tasks.size) await Promise.all(queue.tasks)
  }
  return { api, settle, delivered, store, app, id }
}

test('field catalog covers every supported combination and separates recommendations from user decisions', async (t) => {
  const { api } = harness(t)
  const { specs } = (await api('options')).json()
  assert.equal(specs.length, catalog.flatMap((x) => x.kinds).length)
  for (const p of catalog)
    for (const kind of p.kinds)
      assert.ok(specs.some((s: { id: string; kind: string }) => p.id === s.id && kind === s.kind))
  const { fields, unmanaged } = (await api('options?kind=video&platform=bilibili')).json().specs[0]
  const get = (k: string) => fields.find((f: { key: string }) => f.key === k)
  assert.equal(get('biliCategory').choices.length, 30)
  assert.equal(get('biliCover').owner, 'setting')
  assert.equal(get('biliDeclaration').choices.length, 5)
  assert.equal(get('biliDeclaration').owner, 'user')
  assert.equal(get('biliDeclaration').defaultValue, '内容无需标注')
  assert.equal(get('tags').max, 10)
  assert.ok(unmanaged.includes('定时发布'))
  assert.equal((await api('options?kind=article&platform=douyin')).statusCode, 400)
})
test('external drafts cannot override declarations or add unselected targets', async (t) => {
  const { api, store } = harness(t)
  assert.equal((await api('ai/generate', video)).statusCode, 404)
  for (const variants of [
    { bilibili: { biliDeclaration: '内容无需标注' } },
    { douyin: { biliCategory: '音乐' } },
    { bilibili: { biliCover: 6 } },
    { weibo: { title: '额外平台' } },
    { bilibili: { original: true } },
  ]) {
    assert.equal((await api('check', { ...video, variants })).statusCode, 400)
  }
  assert.equal(store.history().length, 0)
})
test('per-platform limits are applied after merging shared and independent fields', async (t) => {
  const { api } = harness(t)
  const payload = {
    ...video,
    title: '长'.repeat(35),
    variants: {
      xiaohongshu: { title: '短标题' },
      douyin: { title: '抖音版' },
      bilibili: { tags: Array.from({ length: 10 }, (_, i) => '标签' + i) },
    },
  }
  const preview = (await api('check', payload)).json()
  assert.deepEqual(preview.errors, ['请上传一个视频'])
  assert.equal(preview.previews.bilibili.biliDeclaration, '内容无需标注')
  assert.equal(preview.previews.bilibili.title, payload.title)
  assert.equal(preview.previews.douyin.title, '抖音版')
  assert.equal(preview.previews.douyin.brief, undefined)
  assert.equal(preview.previews.bilibili.variants, undefined)
  const bad = (
    await api('check', {
      ...payload,
      variants: { xiaohongshu: { body: '字'.repeat(1000), tags: ['测试'] } },
    })
  ).json()
  assert.ok(bad.errors.some((e: string) => e.includes('小红书 标题最多 20 字')))
  assert.ok(bad.errors.some((e: string) => e.includes('抖音 标题最多 30 字')))
  assert.ok(bad.errors.some((e: string) => e.includes('正文和标签合计')))
})
test('preview, SQLite, queue and failed delivery retries use the same platform-specific copy', async (t) => {
  const { api, settle, delivered, store, id } = harness(t)
  const result = {
    draft: {
      ...video,
      media: [id],
      variants: Object.fromEntries(
        targets.map((p) => [
          p,
          {
            title: specFor(p, 'video').name + '的日落',
            body: '日落',
            tags: ['日落'],
            ...(p === 'bilibili' ? { biliCategory: '音乐' } : {}),
          },
        ]),
      ),
    },
  }
  assert.equal((await api('check', result.draft)).json().ok, true)
  assert.equal((await api('jobs', { ...result.draft, biliDeclaration: '无效值' })).statusCode, 400)
  const d = { ...result.draft, biliDeclaration: '含AI生成内容' }
  assert.equal((await api('drafts', d, 'PUT')).statusCode, 200)
  assert.deepEqual((await api('drafts')).json().drafts[0], JSON.parse(JSON.stringify(d)))
  assert.equal(store.history().length, 0)
  const check = (await api('check', d)).json()
  assert.equal(check.ok, true)
  const job = await api('jobs', d)
  assert.equal(job.statusCode, 202, job.body)
  await settle()
  assert.equal(delivered.length, 4)
  await api('jobs/' + job.json().id + '/retry/kuaishou', {})
  await settle()
  assert.equal(delivered.length, 5)
  for (const sent of delivered) {
    const p = sent.platforms[0]
    assert.deepEqual(sent, check.previews[p])
    assert.equal(sent.title, specFor(p, 'video').name + '的日落')
    assert.equal(sent.biliDeclaration, p === 'bilibili' ? d.biliDeclaration : undefined)
  }
})
test('external articles support summaries, categories and strict confirmation boundaries', async () => {
  const d: Draft = {
    ...blank('article'),
    body: '开发工具使用记录',
    platforms: ['csdn', 'juejin', 'zhihu'],
  }
  const draft: Draft = {
    ...d,
    variants: { juejin: { category: '开发工具' }, csdn: { summary: '技术笔记' } },
  }
  assert.equal(resolved(draft, 'juejin').category, '开发工具')
  assert.equal(resolved(draft, 'csdn').summary, '技术笔记')
  assert.equal(resolved(draft, 'zhihu').summary, undefined)
  assert.equal(draft.original, true)
  assert.equal(resolved(draft, 'csdn').csdnDeclaration, '无声明')
  assert.equal(resolved(draft, 'zhihu').original, false)
  assert.equal(resolved(draft, 'zhihu').csdnDeclaration, undefined)
})
test('missing declarations inherit defaults while explicit choices and opt-outs survive preview', async (t) => {
  const { api, store } = harness(t)
  const article = {
    kind: 'article',
    title: '数据库写入结果校验方法',
    body: '正文',
    tags: ['数据库'],
    platforms: ['csdn'],
  }
  const preview = async (data: object) => (await api('check', data)).json()
  const first = await preview(article)
  assert.equal(first.previews.csdn.original, true)
  assert.equal(first.previews.csdn.csdnDeclaration, '无声明')
  const override = await preview({
    ...article,
    original: false,
    csdnDeclaration: '部分内容由AI辅助生成',
  })
  assert.equal(override.previews.csdn.original, false)
  assert.equal(override.previews.csdn.csdnDeclaration, '部分内容由AI辅助生成')
  assert.ok(override.errors.some((x: string) => x.includes('未勾选原创')))
  const v = await preview({ kind: 'video', platforms: ['bilibili', 'douyin'] })
  assert.equal(v.previews.bilibili.biliDeclaration, '内容无需标注')
  assert.equal(v.previews.douyin.biliDeclaration, undefined)
  assert.equal(store.history().length, 0)
})
test('platform settings UI edits, restores, and reloads drafts without sending jobs', async (t) => {
  const { app, store } = harness(t)
  const base = await app.listen({ host: '127.0.0.1', port: 17493 })
  const browser = await launch()
  t.after(() => browser.close())
  const p = await browser.newPage({ viewport: { width: 1280, height: 930 } })
  p.setDefaultTimeout(7500)
  const errors: string[] = []
  p.on('pageerror', (e) => errors.push(e.message))
  const click = (name: string) => p.getByRole('button', { name, exact: true }).click()
  const dialog = p.locator('#workflow > .flow-page:visible')
  await p.goto(base)
  await click('全选已登录')
  await click('分平台设置')
  await click('哔哩哔哩')
  await dialog.getByLabel('分区', { exact: true }).selectOption('音乐')
  assert.equal(await dialog.getByLabel('创作声明', { exact: true }).inputValue(), '内容无需标注')
  await dialog.getByLabel('推荐封面', { exact: true }).selectOption('3')
  await dialog.getByLabel('标题', { exact: true }).fill('手动修改标题')
  await click('小红书')
  await dialog.getByLabel('标题', { exact: true }).fill('测试标题')
  await click('恢复共用稿')
  assert.equal(await dialog.getByLabel('标题', { exact: true }).inputValue(), '')
  await dialog.getByLabel('标题', { exact: true }).fill('另一份标题')
  await dialog.getByText('独立文案', { exact: true }).waitFor()
  await click('应用到工作台')
  await click('保存草稿')
  await p.getByText(/已保存视频/).waitFor()
  await p.reload()
  await p.getByText(/2 个平台使用独立文案/).waitFor()
  await click('分平台设置')
  await click('哔哩哔哩')
  assert.equal(await dialog.getByLabel('标题', { exact: true }).inputValue(), '手动修改标题')
  assert.equal(await dialog.getByLabel('推荐封面', { exact: true }).inputValue(), '3')
  await p.setViewportSize({ width: 375, height: 830 })
  assert.equal(await p.locator('.writer-body').evaluate((el) => el.scrollWidth <= el.clientWidth), true)
  await click('取消')
  await click('取消全选')
  assert.equal(await p.locator('.writer-notice').count(), 0)
  assert.deepEqual(errors, [])
  assert.equal(store.history().length, 0)
})
