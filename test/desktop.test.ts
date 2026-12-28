import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { browserPaths } from '../src/desktop.ts'
import { portableSeal } from '../src/session.ts'
import { server } from '../src/server.ts'
import { catalog, blank } from '../src/catalog.ts'
import { formats, networks, webSupported, useBrowser } from '../src/direct/catalog.ts'
import { directRequirements, regularRequirements } from '../src/publish-requirements.ts'
import { evidence } from '../src/publish-evidence.ts'
import { accepted } from '../src/direct/http.ts'
import { launch } from '../src/browser.ts'

test('desktop: credentials survive restart, reject edits and never create a new key while reading', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'easy-geo-key-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const value = '登录会话 · ' + randomUUID()
  assert.throws(() => portableSeal('geo1.abc', true, dir))
  const cipher = portableSeal(value, false, dir)
  assert.notEqual(cipher, portableSeal(value, false, dir))
  assert(!cipher.includes(value))
  assert.equal(portableSeal(cipher, true, dir), value)
  const bytes = Buffer.from(cipher.slice(5), 'base64')
  bytes[bytes.length - 1] ^= 1
  assert.throws(() => portableSeal('geo1.' + bytes.toString('base64'), true, dir))
  if (process.platform !== 'win32') {
    const key = join(dir, 'sessions-v1.key')
    assert.equal(statSync(key).mode & 0o777, 0o600)
    chmodSync(key, 0o644)
    assert.throws(() => portableSeal(cipher, true, dir))
  }
  assert(browserPaths('chrome', 'darwin').some((p) => p.includes('Google Chrome.app')))
  assert(browserPaths('msedge', 'linux').includes('/usr/bin/microsoft-edge'))
})
test('desktop: every registered platform and surface has parameter and evidence coverage', () => {
  assert.equal(Object.keys(evidence).length, catalog.length)
  for (const p of catalog) {
    assert.match(evidence[p.id].source, /^https:\/\//)
    for (const k of p.kinds) assert(regularRequirements(p.id, k).media)
  }
  for (const p of networks)
    for (const f of formats[p]) {
      if (webSupported(p)) assert(directRequirements(p, f, true).media)
      if (!useBrowser(p, f)) assert(directRequirements(p, f, false).media)
    }
  assert(directRequirements('youtube', 'short', true).review.includes('儿童受众'))
  assert(directRequirements('youtube', 'short', false).required.includes('儿童受众'))
  assert(directRequirements('tiktok', 'gallery', false).optional.includes('标题'))
  assert(regularRequirements('baijiahao', 'video').required.includes('横版封面'))
})
test('desktop: multiple browser identities, stale account protection, independent tasks and YouTube channel routing', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'easy-geo-multi-'))
  let who = 'first'
  const sent: string[] = []
  const s = server(dir, 17894, undefined, undefined, undefined, {
    protect: async (value) => value,
    browser: {
      login: async () => ({ state: 'session-' + who, account: { id: who, label: who } }),
      verify: async (_, state, id) => {
        assert.equal(state, 'session-' + id)
        return state
      },
      post: async (_, ctx) => {
        assert.equal(ctx.auth.token, 'session-' + ctx.account.id)
        sent.push(ctx.account.id)
        ctx.begin()
        ctx.record('12345')
        return accepted
      },
      close: async () => {},
    },
  })
  t.after(async () => {
    await s.app.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const headers = {
    host: '127.0.0.1:17894',
    authorization: 'Bearer ' + readFileSync(join(dir, 'api-token'), 'utf8').trim(),
  }
  const call = async (
    path: string,
    payload?: object,
    code = 200,
    method: 'POST' | 'DELETE' | 'GET' | 'PUT' = 'POST',
    key = randomUUID(),
  ) => {
    const r = await s.app.inject({
      method,
      url: '/api/' + path,
      payload,
      headers: { ...headers, 'idempotency-key': key },
    })
    assert.equal(r.statusCode, code, path + ' ' + r.body)
    return r.json()
  }
  const draft = { format: 'post', text: 'sample', assets: [] }
  const a = await call('direct/x/browser', {})
  await call('direct/preferences', { background: true }, 200, 'PUT')
  assert.equal((await call('direct', undefined, 200, 'GET')).backgroundOnly, true)
  await call('direct/x/publish', { draft, generation: a.generation }, 409)
  assert.deepEqual(sent, [])
  assert.equal((await call('direct', undefined, 200, 'GET')).results.length, 0)
  await call('direct/x/publish', {
    draft: { ...draft, text: 'background single post' },
    generation: a.generation,
    confirmXWebPost: true,
  }, 202)
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.deepEqual(sent.splice(0), ['first'])
  await call('direct/preferences', { background: false }, 200, 'PUT')
  await call('direct/x/browser', {}, 409)
  who = 'second'
  const b = await call('direct/x/browser', {})
  assert.notEqual(a.generation, b.generation)
  await call('direct/x/check', draft, 409)
  await call('direct/x/browser', undefined, 409, 'DELETE')
  await call('direct/x/verify', { mode: 'browser' }, 409)
  await call('direct/x/verify', { mode: 'browser', generation: b.generation })
  await call('direct/threads/check?generation=' + b.generation, draft, 409)
  for (const c of [b, a]) {
    assert.equal(
      (await call('direct/x/check?generation=' + c.generation, draft)).identity.id,
      c.identity.id,
    )
    const key = randomUUID()
    const request = { generation: c.generation, draft }
    await call('direct/x/publish', request, 202, 'POST', key)
    await call('direct/x/publish', request, 200, 'POST', key)
    await call('direct/x/publish', request, 409)
  }
  assert.deepEqual(sent, ['second', 'first'])
  await call('direct/x/browser?generation=' + a.generation, undefined, 200, 'DELETE')
  await call('direct/x/publish', { draft, generation: a.generation }, 409)
  assert.equal((await call('direct/x/check', draft)).generation, b.generation)
  who = 'channelA'
  await call('direct/youtube/browser', {})
  who = 'channelB'
  const channel = await call('direct/youtube/browser', {})
  const d = {
    ...blank('post'),
    platforms: ['youtube' as const],
    body: 'test channel',
    youtubeWeb: channel.generation,
  }
  assert.equal((await call('check', d)).ok, true)
  const j = s.store.create(randomUUID(), d)
  const meta = s.store.ledger.forJob(j.id, 'youtube')
  assert.equal(meta.label, 'channelB')
  assert.equal(s.store.ledger.account('youtube', meta.profile).generation, channel.generation)
  assert.deepEqual(sent, ['second', 'first'])
})
test('desktop: parameter pages, inline tools and direct account selection do not launch more windows', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'easy-geo-forms-'))
  let n = 0
  const s = server(root, 17895, undefined, undefined, undefined, {
    protect: async (s) => s,
    browser: {
      login: async () => ({ state: 'isolated', account: { id: String(++n), label: 'Test ' + n } }),
      verify: async (_, v) => v,
      post: async () => {
        throw Error('no post expected')
      },
      close: async () => {},
    },
  })
  t.after(async () => {
    await s.app.close()
    rmSync(root, { recursive: true, force: true })
  })
  const url = await s.app.listen({ host: '127.0.0.1', port: 17895 })
  const b = await launch(true)
  t.after(() => b.close())
  const page = await b.newPage({ viewport: { width: 1366, height: 900 } })
  const problems: string[] = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('dialog', (d) => {
    problems.push(d.type())
    void d.dismiss()
  })
  page.on('popup', () => problems.push('popup'))
  page.setDefaultTimeout(12000)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto(url + '/#support')
  await button('投稿参数').click()
  const nav = page.getByRole('navigation', { name: '投稿参数平台列表' })
  await nav.locator('button').first().waitFor()
  assert.equal(await nav.locator('button').count(), catalog.length)
  for (const p of catalog) {
    await nav.getByRole('button', { name: p.name, exact: true }).click()
    await page
      .getByRole('region', { name: p.name + ' 投稿参数' })
      .or(page.getByRole('article', { name: p.name + ' 投稿参数' }))
      .waitFor()
    assert.equal(await page.locator('.requirements-body dt').first().textContent(), '素材')
  }
  await button('平台账号').click()
  const setting = page.getByRole('switch', { name: '仅自动提交' })
  await setting.click()
  await page.locator('[role=switch][aria-checked=true]').waitFor()
  await button('海外直连').click()
  await page.locator('.direct-grid').getByRole('button', { name: 'X (Twitter)' }).click()
  await button('登录').click()
  await button('添加账号').click()
  const select = page.getByLabel('发布身份', { exact: true })
  await select.selectOption({ index: 1 })
  await page.getByText('已登录 · Test 2', { exact: true }).waitFor()
  assert(await button('确认后直接发到 X').isEnabled())
  assert(await button('页内核对 X 稿件').isDisabled())
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await button('关闭').click()
  await button('内容发布').click()
  await button('文章').click()
  await button('素材与排版').click()
  await page.getByRole('region', { name: '素材与排版' }).waitFor()
  assert.equal(await page.locator('dialog[open],[aria-modal=true]').count(), 0)
  await page.keyboard.press('Escape')
  await page.locator('#compose-content').waitFor()
  assert.deepEqual(problems, [])
  assert.equal(s.store.history().length, 0)
})
