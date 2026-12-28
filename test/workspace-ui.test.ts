import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { server } from '../src/server.ts'
import { launch } from '../src/browser.ts'
import { blank } from '../src/shared.ts'
import { transfer, writeRich } from '../src/workspace/article-media.ts'
import { randomUUID } from 'node:crypto'

test('offline workspace: save and restore, schedule two accounts, review evidence and inspect mobile layout', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'geo-ui-')),
    service = server(dir, 17669, {
      login: async () => 'secondary',
      verify: async (p, s) => s,
      publish: async () => assert.fail('no real publish'),
      close: async () => {},
    })
  t.after(async () => {
    await service.app.close()
    rmSync(dir, { recursive: true, force: true })
  })
  service.store.setAccount('weibo', 'connected', '', 'primary')
  const d = { ...blank('post'), platforms: ['weibo' as const], body: '离线验收示例' }
  service.store.save(d)
  const base = await service.app.listen({ host: '127.0.0.1', port: 17669 })
  service.start()
  const b = await launch()
  t.after(() => b.close())
  const p = await b.newPage({ viewport: { width: 1400, height: 980 } })
  p.setDefaultTimeout(9000)
  const errors: string[] = []
  p.on('pageerror', (e) => errors.push(e.message))
  const button = (name: string) => p.getByRole('button', { name, exact: true })
  const click = (name: string) => button(name).click()
  const shot = async (name: string) => {
    if (process.env.EASY_GEO_SCREEN_DIR)
      await p.screenshot({ path: join(process.env.EASY_GEO_SCREEN_DIR, 'geo-' + name + '.png') })
  }
  await p.goto(base)
  assert.deepEqual(
    await p.getByRole('navigation', { name: '主导航' }).getByRole('button').allTextContents(),
    ['内容发布', '平台账号', '发布记录', '内容库', '发布日历', '海外直连'],
  )
  await click('动态')
  await p.getByText('离线验收示例', { exact: true }).first().waitFor({ state: 'attached' })
  await shot('home')
  await p.setViewportSize({ width: 390, height: 844 })
  const jump = p.locator('.ws-jump')
  assert.ok((await jump.boundingBox())!.y < 844)
  await jump.click()
  await p.waitForFunction(() => {
    const rect = document.querySelector('.publish .primary')!.getBoundingClientRect()
    return rect.top > 0 && rect.bottom <= innerHeight
  })
  await p.locator('.ws-back-editor').click()
  await p.waitForFunction(() => document.querySelector('.types')!.getBoundingClientRect().top < 100)
  await p.setViewportSize({ width: 1400, height: 980 })
  await click('存入内容库')
  await click('创建稿件')
  await p.getByText('稿件版本已保存').waitFor()
  await click('内容库')
  await click('查看版本与作品')
  await click('载入工作台')
  await click('平台账号')
  await click('多账号与分组')
  await p
    .locator('#workflow > .flow-page:visible')
    .getByLabel('平台', { exact: true })
    .selectOption('weibo')
  await p.getByLabel('账号备注', { exact: true }).fill('第二账号')
  await click('新增账号')
  await p.getByText('微博 · 第二账号').waitFor()
  await p.keyboard.press('Escape')
  await click('内容发布')
  await click('多账号与排期')
  await click('全选账号')
  await click('预览 2 个目标')
  await click('确认执行与预约')
  await p.getByText('待执行', { exact: true }).first().waitFor()
  assert.equal(service.store.history().length, 0)
  await shot('calendar')
  await click('周')
  await click('月')
  await click('列表')
  await button('取消计划').first().click()
  await click('确认继续')
  await p.getByText('已取消', { exact: true }).waitFor()
  await p.setViewportSize({ width: 375, height: 812 })
  for (const name of ['内容库', '发布日历', '平台账号', '内容发布', '发布记录']) {
    await click(name)
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name)
  }
  assert.deepEqual(errors, [])
})
test('simulated image paste uploads repeated images once and preserves positions in a rich editor', async (t) => {
  const b = await launch()
  t.after(() => b.close())
  const p = await b.newPage()
  p.setDefaultTimeout(4000)
  await p.route('**/*', (r) => r.abort())
  await p.setContent(
    '<div contenteditable="true" style="min-height:150px"></div><script>let n=0;document.querySelector("div").onpaste=e=>{e.preventDefault();if(e.clipboardData.files.length) e.target.innerHTML+="<img src=\\"https://images.example.org/"+(++n)+".png\\">"}</script>',
  )
  const el = p.locator('div'),
    a = randomUUID(),
    c = randomUUID()
  const first = '![图](media:' + a + ')',
    second = '![其他](media:' + c + ')'
  const body = ['# 说明', first, second, first].join('\n\n')
  const converted = await transfer(el, body, ['web/icons/zhihu.png', 'web/icons/zhihu.png'])
  await writeRich(el, converted)
  assert.deepEqual(
    await el.locator('img').evaluateAll((nodes) => nodes.map((n) => n.getAttribute('src'))),
    [1, 2, 1].map((n) => 'https://images.example.org/' + n + '.png'),
  )
  assert.equal(await el.locator('h1').innerText(), '说明')
})

test('loading a revision protects unsaved work and offers an independent copy before switching', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'geo-unsaved-'))
  const service = server(dir, 17677, {
    login: async () => '',
    verify: async () => '',
    publish: async () => assert.fail('must stay offline'),
    close: async () => {},
  })
  t.after(async () => {
    await service.app.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const base = await service.app.listen({ host: '127.0.0.1', port: 17677 })
  const browser = await launch()
  t.after(() => browser.close())
  const p = await browser.newPage()
  p.setDefaultTimeout(6000)
  const click = (name: string) => p.getByRole('button', { name, exact: true }).click()
  await p.goto(base)
  await click('动态')
  const text = p.locator('textarea')
  await text.fill('先保存为第一篇')
  await click('存入内容库')
  await click('创建稿件')
  await p.getByText('稿件版本已保存', { exact: true }).waitFor()
  const open = async () => {
    await click('内容库')
    await click('查看版本与作品')
    await click('载入工作台')
  }
  await text.fill('正在编辑的第二篇')
  await open()
  await click('返回当前编辑')
  assert.equal(await text.inputValue(), '正在编辑的第二篇')
  await open()
  await click('另存并载入')
  await p.getByText('原编辑已另存到内容库，新稿件已载入').waitFor()
  assert.equal(await text.inputValue(), '先保存为第一篇')
  assert.deepEqual(
    service.store.db
      .prepare("SELECT json_extract(content,'$.body') body FROM revisions ORDER BY rowid")
      .all()
      .map((x) => x.body),
    ['先保存为第一篇', '正在编辑的第二篇'],
  )
  assert.equal(service.store.drafts().length, 0)
  assert.equal(service.store.history().length, 0)
})

test('guided publishing, crash recovery, local image editing and template preview stay offline', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'geo-guided-'))
  const service = server(dir, 17689, {
    login: async () => '',
    verify: async () => '',
    publish: async () => assert.fail('unexpected publish'),
    close: async () => {},
  })
  t.after(async () => {
    await service.app.close()
    rmSync(dir, { recursive: true, force: true })
  })
  service.store.setAccount('weibo', 'connected', '', 'primary')
  service.store.save({ ...blank('post'), platforms: ['weibo'], body: '原来的手动草稿' })
  const base = await service.app.listen({ host: '127.0.0.1', port: 17689 })
  const b = await launch()
  t.after(() => b.close())
  const p = await b.newPage({ viewport: { width: 1376, height: 920 } })
  const errors: string[] = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(7000)
  const click = (name: string) => p.getByRole('button', { name, exact: true }).click()
  const shot = async (name: string) => {
    if (process.env.EASY_GEO_SCREEN_DIR)
      await p.screenshot({ path: join(process.env.EASY_GEO_SCREEN_DIR, 'geo-' + name + '.png') })
  }
  await p.goto(base)
  await click('动态')
  const body = p.locator('textarea').first()
  await body.fill('中断前的未保存内容')
  await p.getByText(/已自动保存 ·/).waitFor()
  await shot('advanced')
  await p.reload()
  await click('动态')
  await p.locator('details.recovery summary').click()
  await click('恢复自动保存')
  assert.equal(await body.inputValue(), '中断前的未保存内容')
  assert.equal(service.store.drafts()[0].body, '原来的手动草稿')
  await p.locator('.publish-guide button').nth(2).click()
  await p.getByText(/已通过本机校验/).waitFor()
  await click('返回编辑')
  await click('AI 分平台写稿')
  await p.getByLabel('创作说明', { exact: true }).fill('仅用于本次改稿')
  await click('放弃本次编辑')
  assert.equal(await body.inputValue(), '中断前的未保存内容')
  await click('文章')
  await body.fill('第一段介绍\n\n这里是操作步骤。')
  await click('素材与排版')
  const dialog = p.locator('#workflow > .flow-page:visible')
  await dialog.locator('input[type=file]').setInputFiles('web/icons/zhihu.png')
  await dialog.locator('canvas').waitFor()
  await click('方形 1∶1')
  await dialog.getByText(/→ 1080 × 1080/).waitFor()
  await shot('crop')
  await click('生成新图片并预览')
  await dialog.getByText(/1080 × 1080 →/).waitFor()
  await click('插入到正文末尾')
  await click('素材与排版')
  await dialog.getByLabel('排版模板').selectOption('lead')
  await dialog.locator('.article-render blockquote').waitFor()
  await dialog.locator('.article-render img').waitFor()
  await click('应用到正文')
  await click('关闭')
  assert.ok((await body.inputValue()).startsWith('> 第一段介绍'))
  await p.setViewportSize({ width: 390, height: 844 })
  await shot('advanced-mobile')
  assert.ok(
    await p.evaluate(() => {
      const guide = document.querySelector('.publish-guide')!
      const bottom = guide.getBoundingClientRect().bottom
      return (
        [...guide.children].every((c) => c.getBoundingClientRect().bottom <= bottom + 1) &&
        bottom <= document.querySelector('.compose')!.getBoundingClientRect().top
      )
    }),
  )
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.equal(service.store.history().length, 0)
  assert.deepEqual(errors, [])
})
test('anonymous article evidence requires canonical URL, matching title and matching content', async (t) => {
  const { articleReceipt } = await import('../src/browser.ts')
  const b = await launch()
  t.after(() => b.close())
  const p = await b.newPage(),
    url = 'https://juejin.cn/post/123456'
  await p.route('**/*', (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body:
        '<link rel="canonical" href="' +
        url +
        '"><h1>离线标题</h1><article>这是经过核对的离线测试文章正文。</article>',
    }),
  )
  await p.goto(url)
  const d = { ...blank('article'), title: '离线标题', body: '这是经过核对的离线测试文章正文。' }
  assert.equal((await articleReceipt(p, 'juejin', d))?.workId, '123456')
  assert.equal(await articleReceipt(p, 'juejin', { ...d, title: '错误标题' }), undefined)
  assert.equal(
    await articleReceipt(p, 'juejin', { ...d, body: '另一篇完全不同的测试正文。' }),
    undefined,
  )
  await p.locator('link').evaluate((n) => n.setAttribute('href', 'https://juejin.cn/post/999'))
  assert.equal(await articleReceipt(p, 'juejin', d), undefined)
})

test('account health remains available on desktop and phone', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'publisher-health-')),
    service = server(dir, 17690, {
      login: async () => '',
      verify: async () => '',
      publish: async () => assert.fail('offline'),
      close: async () => {},
    })
  t.after(async () => {
    await service.app.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const { store } = service
  for (const platform of ['weibo', 'x'] as const) {
    store.setAccount(platform, 'connected', '运营号', 'session')
  }
  const base = await service.app.listen({ host: '127.0.0.1', port: 17690 })
  const browser = await launch()
  t.after(() => browser.close())
  const p = await browser.newPage({ viewport: { width: 1360, height: 960 } })
  p.setDefaultTimeout(8000)
  const errors: string[] = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(base)
  await p.getByRole('button', { name: '平台账号', exact: true }).click()
  await p.getByText(/账号健康 · 2/).click()
  await p.getByText('连接正常', { exact: true }).first().waitFor()
  await p.setViewportSize({ width: 390, height: 844 })
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.deepEqual(errors, [])
})

test('photo workbench keeps the cover, tags and platform preview in sync without posting', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'geo-preview-'))
  const service = server(dir, 17685, {
    login: async () => 'local',
    verify: async (_, session) => session,
    publish: async () => assert.fail('the preview cannot publish'),
    close: async () => {},
  })
  t.after(async () => {
    await service.app.close()
    rmSync(dir, { recursive: true, force: true })
  })
  for (const id of ['xiaohongshu', 'weibo'] as const)
    service.store.setAccount(id, 'connected', '', 'test-' + id)
  service.store.save({
    ...blank('photo'),
    title: '阳台植物',
    body: '共用正文',
    tags: ['阳台', '绿植'],
    platforms: ['xiaohongshu', 'weibo'],
    variants: { weibo: { body: '微博独立文案' } },
  })
  const url = await service.app.listen({ host: '127.0.0.1', port: 17685 })
  const browser = await launch()
  t.after(() => browser.close())
  const p = await browser.newPage({ viewport: { width: 1280, height: 960 } })
  const click = (name: string) => p.getByRole('button', { name, exact: true }).click()
  p.setDefaultTimeout(8000)
  await p.goto(url)
  await click('图文')
  const preview = p.getByRole('region', { name: '平台效果预览' })
  await preview.getByText('共用正文', { exact: true }).waitFor()
  await p
    .locator('.compose input[type=file]')
    .first()
    .setInputFiles(['web/icons/zhihu.png', 'web/icons/juejin.png'])
  const thumbs = p.locator('.thumb')
  await thumbs.nth(1).locator('img').waitFor()
  await thumbs.nth(1).dragTo(thumbs.first())
  assert.equal(await thumbs.first().getAttribute('title'), 'juejin.png')
  await thumbs.first().getByText('封面').waitFor()
  await click('下一张图片')
  await preview.getByText('2 / 2', { exact: true }).waitFor()
  await click('移除标签 阳台')
  await click('预览微博')
  await preview.getByText('微博独立文案', { exact: true }).waitFor()
  await click('微调文案')
  assert.equal(
    await p
      .locator('#workflow > .flow-page:visible')
      .locator('.writer-tabs [aria-pressed=true]')
      .innerText(),
    '微博',
  )
  await click('取消')
  await click('预览小红书')
  await preview.getByText('共用正文', { exact: true }).waitFor()
  await click('保存草稿')
  await p.getByText(/已保存图文草稿/).waitFor()
  await p.reload()
  await click('图文')
  await thumbs.first().getByText('封面').waitFor()
  assert.equal(await thumbs.first().getAttribute('title'), 'juejin.png')
  assert.deepEqual(service.store.drafts()[0].tags, ['绿植'])
  assert.equal(service.store.history().length, 0)
})
