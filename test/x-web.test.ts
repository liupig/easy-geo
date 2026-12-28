import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as pause } from 'node:timers/promises'
import { launch } from '../src/browser.ts'
import { server } from '../src/server.ts'
import { installed, openStudio, studioArgs } from '../src/direct/profile-login.ts'
import {
  XLogin,
  readXAccount,
  waitForX,
  xStatus,
  xCardDestination,
  matchesXText,
  renderedXPosts,
  postXWeb,
  prepareX,
} from '../src/direct/x-web.ts'
import { home, StudioSignInRequired } from '../src/direct/web-sites.ts'
import { type Context, Http } from '../src/direct/http.ts'
import { type DirectDraft, segments } from '../src/direct/catalog.ts'

const header =
  '<header><nav><a data-testid="AppTabBar_Profile_Link" href="/Artist">Profile</a></nav><button data-testid="SideNav_AccountSwitcher_Button">@Artist</button><button data-testid="SideNav_NewTweet_Button" onclick="document.querySelector(\'dialog\').showModal();history.pushState({},\'\',\'/compose/post\')">Post</button></header>'
const form =
  header +
  `<dialog role="dialog">
<section><div contenteditable="true" data-testid="tweetTextarea_0"></div></section>
<button data-testid="addButton" onclick="this.previousElementSibling.append(this.previousElementSibling.firstElementChild.cloneNode(false))">+</button>
<input data-testid="fileInput" type="file" multiple onchange="for(const f of this.files){const b=document.createElement('button');b.dataset.testid='removeMedia';b.textContent=f.name;this.after(b)}">
<button data-testid="tweetButton" onclick="document.querySelector('dialog').close();document.querySelector('aside').innerHTML='<a href=/Artist/status/2000000000000000001>View</a>'">Post</button>
</dialog><aside data-testid="toast"></aside><style>[contenteditable]{min-height:35px;min-width:200px}</style>`
const account = { id: 'artist', label: '@Artist' }

test('X login uses a private desktop profile, resumes after restart, checks owner and deletes only its own profile', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'geo-x-login-'))
  const env = process.env.EASY_GEO_X_CLIENT_ID
  delete process.env.EASY_GEO_X_CLIENT_ID
  let profile = '',
    loginCount = 0,
    owner = 'Artist'
  const runtime = {
    installed,
    async interactive(_exe: string, path: string, site: 'youtube' | 'x') {
      assert.equal(site, 'x')
      const args = studioArgs(path, site)
      assert.equal(args.at(-1), 'https://x.com/i/flow/login')
      assert(!args.some((a) => /automation|debugging|headless|no-sandbox/.test(a)))
      assert(path.startsWith(join(dir, 'x-')))
      profile = path
      loginCount++
    },
    async open(exe: string, path: string, headless: boolean) {
      assert.equal(path, profile)
      assert.equal(headless, true)
      const ctx = await openStudio(exe, path, true)
      await ctx.route('**/*', (route) =>
        route.request().url() === home('x')
          ? route.fulfill({
              contentType: 'text/html; charset=utf-8',
              body: owner
                ? header.replaceAll('Artist', owner)
                : '<button data-testid="loginButton">Log in</button>',
            })
          : route.abort(),
      )
      return ctx
    },
  }
  const initial = new XLogin(dir, runtime)
  const first = await initial.login()
  assert.deepEqual(first.account, account)
  assert(first.state.startsWith('x-profile:'))
  await initial.close()
  const xLogin = new XLogin(dir, runtime)
  assert(xLogin.status?.canRetry)
  const port = 17725
  const s = server(dir, port, undefined, undefined, undefined, {
    xLogin,
    protect: async (value) => value,
  })
  t.after(async () => {
    await s.app.close()
    if (env === undefined) delete process.env.EASY_GEO_X_CLIENT_ID
    else process.env.EASY_GEO_X_CLIENT_ID = env
    rmSync(dir, { recursive: true, force: true })
  })
  async function call(path = '', payload?: object, status = 200, del = false) {
    const r = await s.app.inject({
      method: del ? 'DELETE' : payload ? 'POST' : 'GET',
      url: '/api/direct' + path,
      headers: {
        host: '127.0.0.1:' + port,
        authorization: 'Bearer ' + readFileSync(join(dir, 'api-token'), 'utf8').trim(),
      },
      payload,
    })
    assert.equal(r.statusCode, status, r.body)
    assert(!r.body.includes('x-profile:'))
    return r.json()
  }
  async function done() {
    for (let i = 0; i < 180; i++) {
      const o = await call()
      if (!o.xLogin || o.xLogin.phase === 'error') return o
      await pause(100)
    }
    throw Error('X login did not settle')
  }
  const r = await call('/x/login', { format: 'post', checkOnly: true })
  assert(r.pending)
  const info = await done()
  assert(!info.xLogin)
  assert.deepEqual(info.connections[0].identity, account)
  assert.equal(loginCount, 1)
  const generation = info.connections[0].generation
  await call('/x/verify', { mode: 'browser' })
  owner = 'Other'
  await call('/x/verify', { mode: 'browser' }, 409)
  assert((await call()).connections[0].needsLogin)
  assert(!(await call('/x/check', { format: 'post', text: 'demo', assets: [] })).connected)
  owner = 'Artist'
  await call('/x/reconnect', { generation, checkOnly: true })
  const reconnected = await done()
  assert(!reconnected.xLogin)
  assert.equal(reconnected.connections[0].generation, generation)
  await call('/x/browser', undefined, 200, true)
  assert(!existsSync(profile))
  assert(existsSync(dir))
})

test('X restores the signed-in navigation on a short desktop before matching its owner', async (t) => {
  const b = await launch()
  t.after(() => b.close())
  const page = await b.newPage({ viewport: { width: 786, height: 506 } })
  await page.route('**/*', (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<style>@media(max-height:800px){header nav{display:none}}</style>' + header,
    }),
  )
  await page.goto(home('x'))
  assert.equal(await readXAccount(page), undefined)
  assert.deepEqual(await waitForX(page, account.id), account)
  await assert.rejects(waitForX(page, 'wrong'), StudioSignInRequired)
})

test('X login never binds a feed author, onboarding screen, other origin, or conflicting handle', async (t) => {
  const b = await launch()
  t.after(() => b.close())
  const page = await b.newPage()
  await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: header }))
  await page.goto(home('x'))
  assert.deepEqual(await readXAccount(page), account)
  await page.setContent(header.replace('@Artist', '@Other'))
  assert.equal(await readXAccount(page), undefined)
  await page.setContent(
    '<article><a data-testid="AppTabBar_Profile_Link" href="/Wrong">Other</a></article>',
  )
  assert.equal(await readXAccount(page), undefined)
  await page.goto('https://x.com/i/jf/onboarding/web')
  await assert.rejects(waitForX(page), StudioSignInRequired)
  await page.goto('https://x.com.example.org/home')
  assert.equal(await readXAccount(page), undefined)
  assert(!xStatus('https://x.com.example.org/artist/status/2000000000000000001', 'artist'))
  assert(!xStatus('/another/status/2000000000000000001', 'artist'))
  assert.equal(xStatus('/i/status/2000000000000000001', 'artist'), '2000000000000000001')
})

test('X Chrome composer reads back text, photos, video and a two-part thread and requires matching new receipts', async (t) => {
  const b = await launch()
  const dir = mkdtempSync(join(tmpdir(), 'geo-x-editor-'))
  t.after(async () => {
    await b.close()
    rmSync(dir, { recursive: true, force: true })
  })
  for (const format of ['post', 'photo', 'video', 'thread'] as const) {
    const ctx = await b.newContext()
    const page = await ctx.newPage()
    const d: DirectDraft = {
      format,
      text: format === 'thread' ? '山水第一段\n---\n小舟第二段' : '水月青绿',
      assets:
        format === 'photo'
          ? [{ kind: 'photo' }, { kind: 'photo' }]
          : format === 'video'
            ? [{ kind: 'video' }]
            : [],
    }
    const ids: string[] = []
    let begins = 0
    const c: Context = {
      account,
      net: new Http(),
      d,
      files: d.assets.map((a, i) => {
        const name = i + (a.kind === 'photo' ? '.png' : '.mp4'),
          path = join(dir, name)
        writeFileSync(path, 'fixture')
        return { file: new Blob(['fixture']), path, name }
      }),
      auth: { token: 'test' },
      key: 'test',
      begin() {
        begins++
      },
      record(id) {
        ids.push(id)
      },
      confirmXWebPost: true,
    }
    await ctx.route('**/*', (r) => {
      const body = segments(d)
        .map(
          (text, i) =>
            '<article data-testid="tweet"><a href="/Artist/status/200000000000000000' +
            (i + 1) +
            '"><time datetime="' +
            new Date().toISOString() +
            '">now</time></a><div data-testid="tweetText">' +
            text +
            '</div>' +
            (format === 'photo'
              ? '<a href="/Artist/status/2000000000000000001/photo/1">1</a><a href="/Artist/status/2000000000000000001/photo/2">2</a>'
              : format === 'video'
                ? '<video></video>'
                : '') +
            '</article>',
        )
        .join('')
      return r.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: r.request().url() === home('x') ? form : body,
      })
    })
    await page.goto(home('x'))
    if (format === 'post') {
      await page.locator('[contenteditable]').evaluate((el) => {
        el.textContent = '已有草稿'
      })
      await assert.rejects(prepareX(page, c), /草稿/)
      assert.equal(begins, 0)
      await page.goto(home('x'))
    }
    const result = await postXWeb(page, c)
    assert.equal(result.state, 'accepted')
    assert.equal(begins, 1)
    assert.deepEqual(
      ids,
      segments(d).map((_, i) => '200000000000000000' + (i + 1)),
    )
    await page.goto('https://x.com/Artist/status/' + ids[0])
    assert.equal((await renderedXPosts(page, 'other')).length, 0)
    await ctx.close()
  }
})

test('X link cards require the exact original destination and never follow external redirects', async () => {
  const short = 'https://t.co/abc123'
  const target = 'https://youtu.be/example'
  const requests: string[] = []
  const resolve = (url: string) =>
    xCardDestination(url, async (input, init) => {
      requests.push(String(input))
      assert.equal(init?.redirect, 'manual')
      assert.equal(init?.credentials, 'omit')
      return new Response(null, { status: 301, headers: { Location: target } })
    })
  const row = { text: '主体段落', card: short }
  assert(await matchesXText(row, '主体段落\n' + target, resolve))
  assert(!(await matchesXText(row, '主体段落\nhttps://youtu.be/wrong', resolve)))
  assert(!(await matchesXText(row, '其他内容\n' + target, resolve)))
  assert(!(await matchesXText({ text: row.text }, '主体段落\n' + target, resolve)))
  assert(
    !(await matchesXText(
      { ...row, card: 'https://t.co.example.org/link' },
      '主体段落\n' + target,
      resolve,
    )),
  )
  assert.deepEqual(requests, [short, short])
})
