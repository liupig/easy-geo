import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, existsSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as pause } from 'node:timers/promises'
import { server } from '../src/server.ts'
import {
  YouTubeLogin,
  installed,
  openStudio,
  studioArgs,
  studioIssue,
  waitForStudio,
} from '../src/direct/youtube-login.ts'
import { home, readStudioAccount } from '../src/direct/web-sites.ts'
import { launch } from '../src/browser.ts'

test(
  'YouTube sign-in uses a separate ordinary browser and checks the Studio channel only after exit',
  { timeout: 55000 },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'easy-geo-yt-test-'))
    const prev = process.env.EASY_GEO_YOUTUBE_CLIENT_ID
    delete process.env.EASY_GEO_YOUTUBE_CLIENT_ID
    const account = 'UC' + 'a'.repeat(22)
    let count = 0,
      verifications = 0,
      profile = '',
      finish!: () => void,
      simulateSaveError = false,
      cancel = false
    const signedIn = new Promise<void>((resolve) => {
      finish = resolve
    })
    const studio = new YouTubeLogin(root, {
      installed,
      async interactive(_exe, dir) {
        count++
        profile = dir
        assert(dir.startsWith(root + '\\youtube-') || dir.startsWith(root + '/youtube-'))
        const args = studioArgs(dir)
        assert.equal(args.at(-1), home('youtube'))
        assert(!args.some((a) => /debugging|automation|headless|no-sandbox/.test(a)))
        assert(args.includes('--user-data-dir=' + dir))
        if (cancel) throw Error('closed')
        await signedIn
      },
      async open(exe, dir, headless) {
        assert.equal(dir, profile)
        assert.equal(headless, true, 'verification must never show a desktop window')
        verifications++
        // Fake Studio responses allow this fixture to run in a hidden test window.
        const ctx = await openStudio(exe, dir, true)
        await ctx.route('**/*', (r) => {
          if (r.request().url() !== home('youtube')) return r.abort()
          return r.fulfill({
            contentType: 'text/html',
            body:
              '<ytcp-header><button id="create-icon">Create</button></ytcp-header><b id="channel-name">Sample channel</b><script>history.replaceState({}, "", "/channel/' +
              account +
              '")</script>',
          })
        })
        return ctx
      },
    })
    const port = 17726,
      host = '127.0.0.1:' + port
    const s = server(root, port, undefined, undefined, undefined, {
      studio,
      protect: async (value) => {
        if (simulateSaveError) throw new Error('Simulated storage error')
        return value
      },
    })
    const headers = {
      host,
      authorization: 'Bearer ' + readFileSync(join(root, 'api-token'), 'utf8').trim(),
    }
    const call = async (path: string, method: 'POST' | 'GET' | 'DELETE' = 'GET', payload?: object) => {
      const res = await s.app.inject({ method, url: '/api/direct' + path, headers, payload })
      assert.equal(res.statusCode, 200, res.body)
      return res.json()
    }
    const b = await launch()
    t.after(async () => {
      finish()
      await b.close()
      await s.app.close()
      rmSync(root, { recursive: true, force: true })
      if (prev === undefined) delete process.env.EASY_GEO_YOUTUBE_CLIENT_ID
      else process.env.EASY_GEO_YOUTUBE_CLIENT_ID = prev
    })
    await s.app.listen({ host: '127.0.0.1', port })
    const p = await b.newPage()
    p.setDefaultTimeout(10000)
    await p.goto('http://' + host + '/#direct/youtube')
    const panel = p.getByRole('region', { name: '海外直连' })
    await panel.getByText(/专用浏览器中登录/).waitFor()
    await panel.getByRole('button', { name: '登录', exact: true }).click()
    await panel.getByText(/关闭这个专用窗口/).waitFor()
    assert.equal((await call('')).youtubeLogin.phase, 'waiting')
    assert((await call('/youtube/login', 'POST', { format: 'short' })).pending)
    assert.equal(count, 1)
    assert.equal(verifications, 0)
    assert.equal((await call('')).connections.length, 0)
    finish()
    await panel.getByText(/已登录 · Sample channel/).waitFor()
    const current = await call('')
    assert.equal(current.connections.length, 1)
    assert.equal(current.connections[0].identity.id, account)
    assert(!JSON.stringify(current).includes('youtube-profile:'))
    assert(!current.youtubeLogin)
    const auth = JSON.parse(
      String(
        s.store.db.prepare("SELECT session FROM direct_connections WHERE slot='youtube:browser'").get()!
          .session,
      ),
    )
    assert.match(auth.token, /^youtube-profile:(chrome|msedge):[a-f0-9-]{36}$/)
    await call('/youtube/verify', 'POST', { mode: 'browser' })
    assert.equal(verifications, 2)
    await assert.rejects(studio.release('youtube-profile:chrome:../'), /资料无效/)
    const unrelated = join(root, 'keep')
    writeFileSync(unrelated, 'safe')
    await call('/youtube/browser', 'DELETE')
    assert.equal(existsSync(profile), false)
    assert(existsSync(unrelated))
    cancel = true
    await call('/youtube/login', 'POST', { format: 'short' })
    for (let i = 0; i < 50 && (await call('')).youtubeLogin?.phase !== 'error'; i++) await pause(100)
    const after = await call('')
    assert.equal(after.youtubeLogin.phase, 'error')
    assert.equal(after.youtubeLogin.canRetry, true)
    assert(!after.connections.length)
    assert(existsSync(profile))
    const retained = profile
    assert.equal(new YouTubeLogin(root).status?.canRetry, true)
    assert(!JSON.stringify(after).includes(retained))
    await panel.getByText(/专用浏览器资料已保留/).waitFor()
    await p.setViewportSize({ width: 380, height: 850 })
    assert(await panel.locator('.direct-login').evaluate((el) => el.scrollWidth <= el.clientWidth + 2))
    await panel.getByRole('button', { name: '重新核对频道' }).click()
    await panel.getByText(/已登录 · Sample channel/).waitFor()
    assert.equal(count, 2, 'checking the saved session must not open another login window')
    assert.equal(verifications, 3)
    assert.equal(new YouTubeLogin(root).status, undefined)
    assert(existsSync(retained))
    const conflict = await s.app.inject({
      method: 'DELETE',
      url: '/api/direct/youtube/pending',
      headers,
    })
    assert.equal(conflict.statusCode, 409)
    assert(existsSync(retained))
    await call('/youtube/browser', 'DELETE')
    assert(!existsSync(retained))
    cancel = false
    simulateSaveError = true
    await call('/youtube/login', 'POST', { format: 'short' })
    for (let i = 0; i < 50 && (await call('')).youtubeLogin?.phase !== 'error'; i++) await pause(100)
    const failedSave = await call('')
    assert.equal(failedSave.youtubeLogin.canRetry, true)
    assert(!failedSave.connections.length)
    assert.equal(verifications, 4)
    assert(existsSync(profile))
    await call('/youtube/pending', 'DELETE')
    assert(!existsSync(profile))
    assert(!new YouTubeLogin(root).status)
    assert(existsSync(unrelated))
  },
)

test('Studio follows slow Google redirects and accepts only an unambiguous channel from the Studio shell', async (t) => {
  const b = await launch()
  t.after(() => b.close())
  const page = await b.newPage()
  const id = 'UC' + 'c'.repeat(22)
  const other = 'UC' + 'b'.repeat(22)
  const homeUrl = home('youtube')
  const google = 'https://accounts.google.com/v3/signin/identifier?private=ignored'
  const channel = homeUrl + 'channel/' + id
  const header =
    '<ytcp-header><button id="create-icon" hidden>隐藏</button><button>创建</button></ytcp-header>'
  const nav = (key: string) =>
    '<ytcp-navigation-drawer><div id="entity-name">测试频道</div><a href="/channel/' +
    key +
    '/videos">内容</a></ytcp-navigation-drawer>'
  let html = header + nav(id)
  await page.route('**/*', (r) =>
    r.fulfill({
      contentType: 'text/html; charset=utf-8',
      body:
        r.request().url() === google
          ? '<script>setTimeout(()=>location.href="' + homeUrl + '",3200)</script>'
          : html,
    }),
  )
  await page.goto(google)
  assert.equal(await readStudioAccount('youtube', page), undefined)
  assert.deepEqual(await waitForStudio(page), { id, label: '测试频道' })
  await assert.rejects(waitForStudio(page, other), /频道与已连接频道不同/)
  html = header + '<main><a href="/channel/' + id + '">其他人的作品</a></main>'
  await page.goto(homeUrl)
  assert.equal(await readStudioAccount('youtube', page), undefined)
  html = header + nav(id) + nav(other)
  await page.goto(homeUrl)
  assert.equal(await readStudioAccount('youtube', page), undefined)
  html = header + nav(other)
  await page.goto(channel)
  assert.equal(await readStudioAccount('youtube', page), undefined)
  html = header + nav(id)
  await page.goto('https://www.youtube.com/channel/' + id)
  assert.equal(await readStudioAccount('youtube', page), undefined)
  await page.goto(channel)
  assert.equal((await readStudioAccount('youtube', page))?.id, id)
  html = header + nav(id) +
    '<div role="dialog" hidden>你目前已退出登录。请登录你的频道以继续使用工作室。</div>' +
    '<script>setTimeout(()=>document.querySelector("[role=dialog]").hidden=false,750)</script>'
  await page.goto(channel)
  await assert.rejects(waitForStudio(page, id), /已退出登录/)
  assert.equal(await readStudioAccount('youtube', page), undefined)
  html = header + nav(id) + '<div role="dialog">You’re signed out. Sign in to continue using Studio.</div>'
  await page.goto(channel)
  await assert.rejects(waitForStudio(page, id), /已退出登录/)
  html =
    '<main>你使用的是不受支持的浏览器或较早版本的浏览器，这可能会导致 YouTube 工作室运行缓慢或不稳定。</main>'
  await page.goto(homeUrl)
  await assert.rejects(waitForStudio(page), /未能在后台打开/)
  assert.match(studioIssue(google), /Google 登录页/)
  assert(!studioIssue(google).includes('private'))
  assert.match(studioIssue('https://accounts.google.com/v3/signin/challenge/pwd'), /进一步验证/)
  assert.match(studioIssue('https://www.youtube.com/channel_switcher'), /选择或创建频道/)
})

test('expired Studio reconnect keeps the bound profile and generation and refuses a different channel', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'geo-studio-bound-'))
  const original = 'UC' + 'v'.repeat(22)
  let channel = original, expired = false, profile = '', logins = 0
  const studio = new YouTubeLogin(root, {
    installed,
    async interactive(_exe, dir) {
      if (profile) assert.equal(dir, profile)
      profile = dir
      logins++
    },
    async open(exe, dir) {
      assert.equal(dir, profile)
      const ctx = await openStudio(exe, dir, true)
      await ctx.route('**/*', r => r.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: '<ytcp-header><button>创建</button></ytcp-header><ytcp-navigation-drawer><div id="entity-name">Test channel</div><a href="/channel/' + channel + '/videos">内容</a></ytcp-navigation-drawer>' +
          (expired ? '<div role="dialog">你目前已退出登录</div>' : ''),
      }))
      return ctx
    }
  })
  const port = 17667
  const s = server(root, port, undefined, undefined, undefined, {studio, protect: async x=>x})
  const headers = {host:'127.0.0.1:'+port, authorization: 'Bearer ' + readFileSync(join(root,'api-token'),'utf8').trim()}
  const call = async (path='', payload?: object, status=200)=>{
    const res=await s.app.inject({method:payload?'POST':'GET',url:'/api/direct'+path,headers,payload})
    assert.equal(res.statusCode,status,res.body)
    return res.json()
  }
  const wait=async()=>{
    for(let i=0;i<100;i++){
      const data=await call()
      if(!data.youtubeLogin || data.youtubeLogin.phase==='error')return data
      await pause(100)
    }
    throw Error('timeout')
  }
  const b=await launch()
  t.after(async()=>{await b.close();await s.app.close();rmSync(root,{recursive:true,force:true,maxRetries:4})})
  await s.app.listen({port,host:'127.0.0.1'})
  const bound=await call('/youtube/browser',{})
  const {generation}=bound
  expired=true
  await call('/youtube/verify',{mode:'browser'},409)
  const gone=await call()
  assert.equal(gone.connections[0].needsLogin,true)
  assert.equal(gone.youtubeLogin.reconnect,true)
  assert.equal(s.store.ledger.account('youtube','youtube:browser').state,'expired')
  assert(!JSON.stringify(gone).includes('youtube-profile:'))
  const p=await b.newPage()
  await p.goto('http://127.0.0.1:'+port+'/#direct/youtube')
  const panel=p.getByRole('region',{name:'海外直连'})
  await panel.getByText(/已保留频道/).waitFor({timeout:6000})
  assert.equal(await panel.getByRole('button',{name:'清除登录资料'}).count(),0)
  assert.equal(await panel.getByText(/已登录 · Test channel/).count(),0)
  expired=false
  channel='UC'+'z'.repeat(22)
  await call('/youtube/reconnect',{generation,checkOnly:true})
  const wrong=await wait()
  assert(wrong.connections[0].needsLogin)
  assert.equal(wrong.connections[0].identity.id,original)
  assert.equal(logins,1)
  channel=original
  await panel.getByRole('button',{name:'重新登录',exact:true}).click()
  await panel.getByText('已登录 · Test channel').waitFor({timeout:12000})
  const ok=await wait()
  assert.deepEqual(ok.connections,[bound])
  assert.equal(logins,2)
  assert.equal(ok.youtubeLogin,undefined)
  assert.equal(s.store.ledger.account('youtube','youtube:browser').state,'connected')
})

test('Studio keeps one dedicated profile through probe failure and restart, then reconnects without opening a new login', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'geo-retry-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }))
  let dir = '',
    opened = 0,
    attempts = 0
  const id = 'UC' + 'x'.repeat(22)
  const runtime = {
    installed,
    async interactive(_exe: string, path: string) {
      opened++
      if (dir) assert.equal(path, dir)
      dir = path
    },
    async open(exe: string, path: string, headless: boolean) {
      assert.equal(path, dir)
      attempts++
      assert.equal(headless, true)
      const ctx = await openStudio(exe, path, true)
      await ctx.route('**/*', (r) =>
        r.fulfill({
          status: attempts < 3 ? 503 : 200,
          contentType: 'text/html',
          body:
            '<ytcp-header><button id="create-icon">Create</button></ytcp-header><ytcp-navigation-drawer><a href="/channel/' +
            id +
            '">Home</a></ytcp-navigation-drawer>',
        }),
      )
      return ctx
    },
  }
  const original = new YouTubeLogin(root, runtime)
  await assert.rejects(original.login(), /HTTP 503/)
  assert(existsSync(dir))
  await original.close()
  const resumed = new YouTubeLogin(root, runtime)
  assert(resumed.status?.canRetry)
  await assert.rejects(resumed.login(), /HTTP 503/)
  assert.equal(opened, 2)
  const restored = await resumed.login(true)
  assert.equal(restored.account.id, id)
  assert.equal(opened, 2)
  await resumed.complete(restored.state)
  assert.equal(new YouTubeLogin(root, runtime).status, undefined)
  await resumed.release(restored.state)
  assert(!existsSync(dir))
  await resumed.close()
})
