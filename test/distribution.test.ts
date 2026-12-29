import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { Browser } from 'playwright-core'
import { server } from '../src/server.ts'
import { launch, publishPage } from '../src/browser.ts'
import {
  catalog,
  groups,
  listPlatforms,
  specFor,
  blank,
  type Platform,
  type Draft,
  type Job,
} from '../src/shared.ts'
import { adapters, browserAdapter } from '../src/platforms/index.ts'
import { StepError, receipt, ready } from '../src/platforms/tools.ts'

const articleIds: Platform[] = ['wechat', 'baijiahao', 'sohu', 'netease', 'penguin', 'jianshu']
const heading = '<input id="title" placeholder="请输入标题">'
const rich = '<div class="ProseMirror" contenteditable="true"></div>'
const send = (name = '发布', message = '发布成功') =>
  "<button onclick=\"document.querySelector('output').textContent='" +
  message +
  '\';this.disabled=true">' +
  name +
  '</button><output></output>'
const articles: Partial<Record<Platform, string>> = {
  wechat:
    '<div class="title-editor__input">' +
    rich +
    '</div>' +
    rich +
    '<button onclick="throw Error(\'must never publish\')">发表</button>' +
    send('保存为草稿', '草稿保存成功'),
  baijiahao:
    '<div class="client_components_titleInput"><div contenteditable="true"></div></div><iframe id="ueditor_0" srcdoc="<body contenteditable=true></body>"></iframe><span>无图</span>' +
    send(),
  sohu: heading + '<div class="ql-editor" contenteditable=true></div>' + send('立即发布'),
  netease:
    '<textarea class="netease-textarea"></textarea><div class="public-DraftEditor-content" contenteditable=true></div>' +
    send(),
  penguin:
    '<div class="omui-articletitle__title1"><span contenteditable="true" class="omui-inputautogrowing__inner"></span></div>' +
    rich +
    send(),
  jianshu:
    '<button onclick="document.querySelector(\'main\').hidden=false">新建文章</button><main hidden><input class="_24i7u"><textarea id="arthur-editor"></textarea>' +
    send('发布文章') +
    '</main>',
}
const videos: Partial<Record<Platform, string>> = {
  channels:
    '<input type="file" accept="video/mp4" onchange="document.querySelector(\'span\').textContent=\'上传成功\'"><span></span><input placeholder="填写短标题有机会获得更多流量"><div class="input-editor" contenteditable=true></div>' +
    send('发表', '发表成功'),
  baijiahao:
    '<input type="file" accept="video/mp4" onchange="document.querySelector(\'span\').textContent=\'上传完成\'"><span></span>' +
    heading +
    '<button data-testid="select-cover" onclick="document.querySelector(\'aside\').hidden=false">选择封面</button><aside hidden role="dialog"><input type="file" accept="image/*" onchange="document.querySelector(\'canvas\').hidden=false"><canvas hidden></canvas><button onclick="this.parentNode.hidden=true">确定</button></aside>' +
    send(),
}
async function editor(b: Browser, id: Platform, kind: Draft['kind'], content?: string) {
  const a = browserAdapter(id),
    url = a.otherUrl?.(kind) ?? a.url
  const p = await b.newPage({ serviceWorkers: 'block' })
  const html = content ?? (kind === 'video' ? videos : articles)[id]
  assert.ok(html)
  const respond = (body: string) => ({
    contentType: 'text/html; charset=utf-8',
    body:
      '<!doctype html><meta charset="utf-8"><style>[contenteditable]{display:block;min-height:25px}</style>' +
      body,
  })
  await p.route('**/*', (route) => {
    const u = route.request().url()
    if (new URL(u).origin !== new URL(url).origin) return route.abort()
    if (!content && id === 'channels' && u === url)
      return route.fulfill(respond('<iframe src="/micro/content/post/create"></iframe>'))
    if (!content && id === 'wechat' && u === url)
      return route.fulfill(
        respond(
          '<script>history.replaceState(null,"","/cgi-bin/home?token=123")</script><div class="weui-desktop-account">测试</div>',
        ),
      )
    return route.fulfill(respond(html))
  })
  await p.goto(url)
  return p
}
test('one registry supplies groups, icons, kinds and editor capabilities', () => {
  // Dashboard links come from individual receipts, so no creator origin belongs in the bundle.
  const bundle = readFileSync('dist/app.js', 'utf8')
  assert.equal(new Set(catalog.map((p) => p.id)).size, 33)
  assert.deepEqual(Object.keys(groups), ['video', 'community', 'media', 'tech'])
  for (const [region, expected] of [
    [undefined, [6, 12, 8, 7]],
    ['cn', [4, 4, 6, 3]],
    ['global', [2, 8, 2, 4]],
  ] as const) {
    assert.deepEqual(
      (Object.keys(groups) as (keyof typeof groups)[]).map(
        (group) => listPlatforms(undefined, group, region).length,
      ),
      expected,
    )
  }
  for (const p of catalog) {
    if (p.provider === 'browser')
      assert.ok(
        !bundle.includes(new URL(browserAdapter(p.id).url).origin),
        p.id + ' browser driver included in UI',
      )
    assert.ok(existsSync('src/platforms/' + p.id + '.ts'))
    assert.ok(existsSync('web/icons/' + p.icon))
    assert.ok(groups[p.group])
    assert.deepEqual(p.kinds, Object.keys(adapters[p.id].formats))
    for (const k of p.kinds) {
      const spec = specFor(p.id, k)
      assert.ok(spec.style && spec.fields.length)
      assert.equal(spec.group, p.group)
      assert.equal(spec.region, p.region)
      assert.equal(spec.mode, p.modes[k])
      if (spec.mode === 'draft') assert.ok(browserAdapter(p.id).draftSuccess)
    }
  }
  assert.deepEqual(
    listPlatforms('video', 'media', 'cn').map((p) => p.id),
    ['baijiahao'],
  )
  assert.equal(listPlatforms('article').length, 15)
  assert.throws(() => specFor('wechat', 'video'), /不支持/)
})

async function setup(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'geo-platforms-'))
  const dir = join(home, '.easy-geo')
  const browser = await launch()
  const submitted: Draft[] = []
  const failures: string[] = []
  const { app, store, queue, start } = server(dir, 17495, {
    async login(id) {
      return 'isolated-' + id
    },
    async verify(_, s) {
      return s
    },
    async close() {
      await browser.close()
    },
    async publish(id, s, d, files, commit) {
      assert.equal(s, 'isolated-' + id)
      const p = await editor(browser, id, d.kind)
      p.on('pageerror', (e) => failures.push(e.message))
      try {
        await publishPage(p, id, d, files, () => {
          commit()
          submitted.push(d)
        })
        const frame = id === 'channels' ? p.frames()[1] : p.mainFrame()
        const values = (
          await Promise.all(
            p
              .frames()
              .map((f) =>
                f
                  .locator('[contenteditable=true],input:not([type=file]),textarea')
                  .evaluateAll((xs) =>
                    xs.map((e) =>
                      e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement
                        ? e.value
                        : e.textContent,
                    ),
                  ),
              ),
          )
        ).flat()
        assert.ok(values.includes(d.title), id + ' title ' + JSON.stringify(values))
        if (d.body)
          assert.ok(
            values.some((v) => v?.replace(/\s/g, '').includes(d.body.replace(/\s/g, ''))),
            id + ' body ' + JSON.stringify(values),
          )
        if (d.kind === 'video') {
          const count = await frame
            .locator('input[type=file]')
            .evaluateAll((inputs) => inputs.map((i) => (i as HTMLInputElement).files?.length))
          assert.deepEqual(count, id === 'baijiahao' ? [1, 1] : [1])
        }
        return s
      } catch (e) {
        failures.push(id + ' ' + (e as Error).message)
        throw e
      } finally {
        await p.close()
      }
    },
  })
  start()
  t.after(async () => {
    await app.close()
    rmSync(home, { recursive: true, force: true })
  })
  const headers = {
    host: '127.0.0.1:17495',
    authorization: 'Bearer ' + readFileSync(join(dir, 'api-token'), 'utf8'),
  }
  const req = (
    url: string,
    payload?: object,
    key = randomUUID(),
    method: 'GET' | 'PUT' | 'POST' = payload ? 'POST' : 'GET',
  ) =>
    app.inject({ url: '/api/' + url, payload, method, headers: { ...headers, 'idempotency-key': key } })
  const settle = async () => {
    while (queue.tasks.size) await Promise.all(queue.tasks)
  }
  return { app, store, browser, submitted, failures, req, settle, home }
}
function isolatedCli(home: string) {
  // Redirect the CLI's fixed loopback endpoint to the disposable server in this test only.
  const startup = `
    import { homedir } from 'node:os'
    if(homedir()!==process.env.HOME) throw Error('Expected an isolated home')
    const request=globalThis.fetch
    globalThis.fetch=(address,options)=>{
      const url=new URL(address)
      if(url.origin!=='http://127.0.0.1:17321') throw Error('Unexpected endpoint')
      url.port='17495'
      return request(url,options)
    }
    await import('./skills/easy-geo/scripts/geo.mjs')`
  return async (...args: string[]) => {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ['--input-type=module', '-e', startup, 'geo.mjs', ...args],
      { env: { ...process.env, HOME: home, USERPROFILE: home }, windowsHide: true, timeout: 10000 },
    )
    return JSON.parse(stdout)
  }
}
test('CLI filters the registry and previews the example without a job, and old servers expose only installed sites', async (t) => {
  const { app, store, browser, home } = await setup(t)
  const base = await app.listen({ host: '127.0.0.1', port: 17495 })
  const cli = isolatedCli(home)
  assert.equal((await cli('platforms', 'article', 'media')).platforms.length, 6)
  assert.equal((await cli('platforms', 'all', 'tech')).accounts.length, 7)
  assert.equal((await cli('platforms', 'all', 'global')).accounts.length, 16)
  assert.equal((await cli('platforms', 'all', 'all', 'global')).platforms.length, 16)
  assert.deepEqual(
    (await cli('platforms', 'article', 'tech', 'global')).platforms.map((p: { id: string }) => p.id),
    ['devto', 'github', 'wordpress', 'qiita'],
  )
  assert.equal((await cli('platforms', 'all', 'video', 'global')).accounts.length, 2)
  assert.equal(
    (await cli('check', 'examples/overseas-post.json')).captions.bluesky,
    'A morning ride along the river. #cycling',
  )
  assert.equal((await cli('options', 'video', 'baijiahao')).specs[0].cover, 'required')
  const check = await cli('check', 'examples/media-article.json')
  assert.equal(check.modes.wechat, 'draft')
  assert.equal(check.modes.netease, 'publish')
  assert.equal(check.previews.wechat.title, '文章发布前，先核对这三项')
  assert.equal(store.history().length, 0)
  const page = await browser.newPage()
  page.setDefaultTimeout(8000)
  await page.route('**/api/platforms', (route) =>
    route.fulfill({
      json: {
        platforms: catalog.slice(0, 10).map(({ id, name, kinds, icon }) => ({ id, name, kinds, icon })),
        accounts: store.accounts().slice(0, 10),
      },
    }),
  )
  await page.goto(base)
  await page.getByText(/当前服务仅提供 10 \/ 33/).waitFor()
  await page.getByRole('button', { name: '平台账号', exact: true }).click()
  assert.equal(await page.locator('.manage').count(), 10)
  assert.equal(await page.getByText('微信视频号').count(), 0)
  await page.unroute('**/api/platforms')
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await page
    .locator('.manage')
    .nth(catalog.length - 1)
    .waitFor()
  assert.equal(await page.locator('.registry-warning').count(), 0)
})
test('CLI and workbench surface a pending Douyin scan immediately and recover without replay', async (t) => {
  const { app, store, browser, home } = await setup(t)
  const base = await app.listen({ host: '127.0.0.1', port: 17495 })
  const cli = isolatedCli(home)
  const page = await browser.newPage()
  page.setDefaultTimeout(8000)
  const job = store.create(randomUUID(), {
    ...blank('video'),
    title: '验证测试',
    platforms: ['douyin', 'kuaishou'],
  })
  store.mark(job.id, 'douyin', 'verifying', '请用抖音 App 扫码验证')
  store.mark(job.id, 'kuaishou', 'preparing')
  assert.equal((await cli('wait', job.id)).deliveries[0].state, 'verifying')
  await page.goto(base)
  await page.getByRole('alert').filter({ hasText: '请用抖音 App 扫码验证' }).waitFor()
  await page.getByRole('button', { name: '发布记录', exact: true }).click()
  await page.getByText('待扫码验证').waitFor()
  store.recover()
  assert.equal(store.job(job.id).deliveries[0].state, 'unknown')
  assert.equal(store.pending().length, 0)
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await page.getByText(/扫码验证期间服务中断/).waitFor()
  assert.equal(await page.getByRole('alert').count(), 0)
  const row = page.locator('.result').filter({ hasText: '抖音' })
  assert.equal(await row.getByRole('button', { name: '重试' }).count(), 0)
  assert.equal(
    await row.getByRole('link').getAttribute('href'),
    'https://creator.douyin.com/creator-micro/content/manage',
  )
})
test(
  'group filters and article batch through API, SQLite, Chrome editors, draft and publish receipts',
  { timeout: 45000 },
  async (t) => {
    const { req, store, submitted, settle, failures } = await setup(t)
    const data = (await req('platforms?kind=article&group=media')).json()
    assert.deepEqual(
      data.platforms.map((p: { id: string }) => p.id),
      ['toutiao', 'wechat', 'baijiahao', 'sohu', 'netease', 'penguin'],
    )
    assert.equal(data.accounts.length, 6)
    assert.equal((await req('platforms?group=other')).statusCode, 400)
    assert.equal((await req('options?kind=video&group=media')).json().specs[0].cover, 'required')
    for (const id of articleIds) {
      assert.equal((await req('platforms/' + id + '/login', {})).statusCode, 202)
      await settle()
      assert.equal((await req('platforms/' + id + '/verify', {})).json().state, 'connected')
    }
    const draft = {
      kind: 'article',
      platforms: articleIds,
      title: '共用标题',
      body: '第一段\n第二段',
      variants: { wechat: { title: '公众号草稿' }, sohu: { body: '搜狐号正文' } },
    }
    const check = (await req('check', draft)).json()
    assert.equal(check.ok, true)
    assert.equal(check.modes.wechat, 'draft')
    assert.equal(check.modes.penguin, 'publish')
    assert.equal(store.history().length, 0)
    const key = randomUUID()
    const created = await req('jobs', draft, key)
    assert.equal(created.statusCode, 202, created.body)
    await settle()
    const job: Job = (await req('jobs/' + created.json().id)).json()
    assert.deepEqual(failures, [])
    assert.deepEqual(
      job.deliveries.map((x) => x.state),
      ['drafted', 'accepted', 'accepted', 'accepted', 'accepted', 'accepted'],
    )
    assert.equal((await req('jobs', draft, key)).json().id, job.id)
    assert.equal((await req('jobs/' + job.id + '/retry/wechat', {})).statusCode, 409)
    assert.equal(submitted.length, 6)
    for (const sent of submitted) assert.deepEqual(sent, check.previews[sent.platforms[0]])
  },
)
test(
  'workbench filters and video round trip with a separate cover, short title and isolated editors',
  { timeout: 45000 },
  async (t) => {
    const { app, browser, store, failures, submitted, settle, req } = await setup(t)
    for (const id of ['channels', 'baijiahao'] as const)
      store.setAccount(id, 'connected', '', 'isolated-' + id)
    const base = await app.listen({ host: '127.0.0.1', port: 17495 })
    const page = await browser.newPage()
    page.setDefaultTimeout(7500)
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
    await page.goto(base)
    await click('平台账号')
    const filters = page.getByRole('group', { name: '筛选平台分类' })
    const region = page.getByLabel('筛选地区')
    assert.equal(await filters.getByRole('button').count(), 5)
    assert.equal(await filters.getByText('海外平台').count(), 0)
    await filters.getByRole('button', { name: /视频创作/ }).click()
    assert.equal(await page.locator('.manage').count(), 6)
    for (const name of ['抖音', 'YouTube'])
      await page.locator('.manage .name').filter({ hasText: name }).waitFor()
    await region.selectOption('global')
    assert.equal(await page.locator('.manage').count(), 2)
    await page.getByLabel('搜索平台').fill('youtube')
    assert.equal(await page.locator('.manage').count(), 1)
    await region.selectOption('cn')
    await page.getByText('没有符合条件的平台').waitFor()
    await click('清除筛选')
    assert.equal(await region.inputValue(), '')
    assert.equal(await page.locator('.manage').count(), 33)
    await page.getByRole('button', { name: /媒体资讯/ }).click()
    assert.equal(await page.locator('.manage').count(), 8)
    await region.selectOption('cn')
    assert.equal(await page.locator('.manage').count(), 6)
    await page.getByLabel('搜索平台').fill('wechat')
    await page.getByText('文章 · 仅存草稿').waitFor()
    assert.equal(await page.locator('.manage').count(), 1)
    await click('内容发布')
    await click('全选已登录')
    await page.locator('.compose input[type=file]:not(#cover)').setInputFiles({
      name: 'video.mp4',
      mimeType: 'video/mp4',
      buffer: Buffer.from('0000ftypisom0000'),
    })
    await page.getByText('video.mp4').waitFor()
    await page.locator('.editor-title input').fill('太短')
    await click('发布到 2 个平台')
    await page.getByRole('status').filter({ hasText: '短标题至少' }).waitFor()
    await page.locator('.editor-title input').fill('湖面倒映 · 夕阳余晖')
    await click('发布到 2 个平台')
    await page.getByRole('status').filter({ hasText: '短标题不支持「·」' }).waitFor()
    assert.equal(store.history().length, 0)
    await page.locator('.editor-title input').fill('湖面倒映夕阳余晖')
    await click('发布到 2 个平台')
    await page.getByRole('status').filter({ hasText: '请上传横版图片封面' }).waitFor()
    assert.equal(store.history().length, 0)
    await page.locator('#cover').setInputFiles('web/icons/zhihu.png')
    await page.getByText(/zhihu.png/).waitFor()
    await page.locator('.compose textarea').fill('傍晚的湖面')
    await click('保存草稿')
    await page.getByText(/已保存视频/).waitFor()
    await page.reload()
    await page.getByText(/zhihu.png/).waitFor()
    const saved = store.drafts()[0]
    const check = (await req('check', saved)).json()
    const variants = { channels: { title: '湖面倒映 夕阳余晖' } }
    const customized = (await req('check', { ...saved, title: '湖面倒映 · 夕阳余晖', variants })).json()
    assert.deepEqual(customized.errors, [])
    assert.equal(customized.previews.channels.title, variants.channels.title)
    assert.equal(customized.previews.baijiahao.title, '湖面倒映 · 夕阳余晖')
    const invalid = (
      await req('check', { ...saved, variants: { channels: { title: '湖面倒映，夕阳余晖' } } })
    ).json()
    assert.ok(invalid.errors.some((message: string) => message.includes('短标题不支持「，」')))
    assert.equal(check.previews.channels.cover, undefined)
    assert.equal(check.previews.baijiahao.body, '')
    assert.equal(check.previews.baijiahao.cover, saved.cover)
    assert.equal((await req('check', { ...saved, cover: saved.media[0] })).json().ok, false)
    await click('发布到 2 个平台')
    await page
      .getByText(/发布记录/)
      .first()
      .waitFor()
    await page.getByText('湖面倒映夕阳余晖', { exact: false }).first().waitFor()
    await settle()
    assert.deepEqual(failures, [])
    assert.equal(submitted.length, 2)
    await click('刷新')
    await page.getByText(/2 \/ 2 个平台已接收/).waitFor()
  },
)
test(
  'workbench distinguishes a local save, a platform draft and a mixed batch on mobile',
  { timeout: 45000 },
  async (t) => {
    const { app, browser, store, failures, submitted, settle } = await setup(t)
    for (const id of ['wechat', 'sohu'] as const) store.setAccount(id, 'connected', '', 'isolated-' + id)
    const base = await app.listen({ host: '127.0.0.1', port: 17495 })
    const page = await browser.newPage({ viewport: { width: 375, height: 840 } })
    page.setDefaultTimeout(9000)
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
    const pick = (name: string) => page.locator('.pick').filter({ hasText: name }).click()
    await page.goto(base)
    await click('平台账号')
    await page.getByLabel('仅已连接').check()
    await page.locator('.manage').nth(1).waitFor()
    assert.equal(await page.locator('.manage').count(), 2)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await click('内容发布')
    await click('文章')
    await pick('微信公众号')
    await page.locator('.editor-title input').fill('本地保存与平台草稿')
    await page.locator('.compose textarea').fill('第一段\n第二段')
    await click('保存草稿')
    await page.getByText(/已保存文章草稿到本机/).waitFor()
    assert.equal(store.history().length, 0)
    await pick('搜狐号')
    await page.getByRole('button', { name: '提交到 2 个平台' }).waitFor()
    await page.getByText(/微信公众号仅存草稿，其余 1 个平台直接投稿/).waitFor()
    await pick('搜狐号')
    await click('保存到平台草稿箱')
    await page.getByText('本地保存与平台草稿', { exact: false }).first().waitFor()
    await settle()
    await click('刷新')
    await page.getByText(/1 \/ 1 个平台已存草稿/).waitFor()
    assert.equal(await page.getByText(/个平台已接收/).count(), 0)
    assert.equal(await page.getByRole('button', { name: /重试/ }).count(), 0)
    assert.deepEqual(
      submitted.map((d) => d.platforms),
      [['wechat']],
    )
    assert.deepEqual(failures, [])
  },
)
test('a local preview or disappearing progress cannot confirm a failed upload', async (t) => {
  const b = await launch()
  t.after(() => b.close())
  for (const id of ['channels', 'baijiahao'] as const) {
    const p = await editor(
      b,
      id,
      'video',
      `<input type="file" accept="video/mp4" onchange="
          document.querySelector('span').textContent='上传中 41%'
          setTimeout(()=>document.querySelector('span').textContent='上传失败',900)">
        <video src="blob:pending"></video><span></span><button>发表</button>`,
    )
    await assert.rejects(
      publishPage(
        p,
        id,
        { ...blank('video'), title: '测试上传失败' },
        id === 'channels' ? ['examples/post.json'] : ['examples/post.json', 'web/icons/zhihu.png'],
        () => assert.fail('failed upload must not submit'),
      ),
      /拒绝了素材/,
    )
  }
})
test('draft receipts reject published, stale and editor text; existing notes remain intact', async (t) => {
  const b = await launch()
  t.after(() => b.close())
  const w = await editor(
    b,
    'wechat',
    'article',
    heading + rich + '<span>发布成功</span><article>草稿保存成功</article>',
  )
  await assert.rejects(
    receipt(w, adapters.wechat, w.url(), 300, adapters.wechat.draftSuccess),
    StepError,
  )
  await w.locator('span').evaluate((s) => (s.textContent = '草稿保存成功'))
  await assert.rejects(
    publishPage(w, 'wechat', blank('article'), [], () => assert.fail('stale receipt')),
    /已有成功提示/,
  )
  const j = await editor(
    b,
    'jianshu',
    'article',
    '<button>新建文章</button><input class="_24i7u" value="旧稿"><textarea id="arthur-editor">原文</textarea>',
  )
  await assert.rejects(
    publishPage(j, 'jianshu', { ...blank('article'), title: '新稿', body: '新文' }, [], () =>
      assert.fail('overwrite'),
    ),
    /已有内容/,
  )
  assert.equal(await j.locator('textarea').inputValue(), '原文')
  assert.equal(await ready(j, adapters.wechat, adapters.wechat.url), false)
})
