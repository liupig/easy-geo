import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { server } from '../src/server.ts'
import { launch } from '../src/browser.ts'
import { prepareStudio } from '../src/direct/web-sites.ts'
import type { Context } from '../src/direct/http.ts'
import type { DirectDraft } from '../src/direct/catalog.ts'
import { blank } from '../src/catalog.ts'

test('main workbench routes regular videos, Shorts and community drafts to the selected Studio channel', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'geo-youtube-workbench-'))
  const seen: DirectDraft[] = []
  const port = 17743,
    host = '127.0.0.1:' + port
  const app = server(dir, port, undefined, undefined, undefined, {
    protect: async (s) => s,
    probe: async (path) => ({
      duration: path.endsWith('.mov') ? 220 : 30,
      portrait: !path.endsWith('.mov'),
    }),
    browser: {
      async login() {
        return { state: 'dummy', account: { id: 'UC' + 'c'.repeat(22), label: 'Test Studio' } }
      },
      async verify(_, state) {
        return state
      },
      async post(p, c) {
        assert.equal(p, 'youtube')
        assert.equal(c.account.label, 'Test Studio')
        assert.equal(c.files.length, c.d.assets.length)
        seen.push(c.d)
        c.begin()
        return { state: 'manual', message: '请核对官网' }
      },
      async close() {},
    },
  })
  const headers = {
    host,
    authorization: 'Bearer ' + readFileSync(join(dir, 'api-token'), 'utf8').trim(),
  }
  const b = await launch()
  t.after(async () => {
    await b.close()
    await app.app.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 4 })
  })
  await app.app.listen({ port, host: '127.0.0.1' })
  const call = async (path: string, payload: object, status = 200) => {
    const r = await app.app.inject({
      method: 'POST',
      url: '/api/' + path,
      headers: { ...headers, 'idempotency-key': randomUUID() },
      payload,
    })
    assert.equal(r.statusCode, status, r.body)
    return r.json()
  }
  const login = await call('direct/youtube/browser', {})
  const p = await b.newPage()
  p.setDefaultTimeout(8500)
  await p.goto('http://' + host)
  const row = p.locator('#publish-targets button.platform').filter({ hasText: 'YouTube' })
  const send = p.getByRole('button', { name: '后台填稿到 YouTube' })
  await row.filter({ hasText: 'Test Studio' }).click()
  assert.equal(await row.getAttribute('aria-pressed'), 'true')
  assert.equal(await p.getByLabel(/YouTube 视频类型/).inputValue(), '普通视频')
  assert(await send.isEnabled())
  assert.equal(await p.getByLabel(/YouTube 分类/).count(), 0)
  assert.equal(await p.getByText(/请先通过 Buffer 连接 YouTube/).count(), 0)
  assert(await p.getByRole('radio', { name: '定时发布' }).isDisabled())
  await p.getByLabel(/YouTube 视频类型/).selectOption('Shorts')
  await p
    .getByRole('group', { name: '内容类型' })
    .getByRole('button', { name: '图文', exact: true })
    .click()
  await row.click()
  assert(await send.isEnabled())
  await p
    .getByRole('group', { name: '内容类型' })
    .getByRole('button', { name: '动态', exact: true })
    .click()
  await row.click()
  await p.getByPlaceholder('输入动态内容').fill('Studio community test')
  const response = p.waitForResponse(
    (r) => r.url().endsWith('/api/jobs') && r.request().method() === 'POST',
  )
  await send.click()
  const res = await response
  assert.equal(res.status(), 202, await res.text())
  await Promise.all([...app.queue.tasks])
  const job = app.store.job((await res.json()).id)
  assert.equal(job.deliveries[0].state, 'unknown')
  assert.equal(job.deliveries[0].label, 'Test Studio')
  assert.equal(job.deliveries[0].manageUrl, 'https://studio.youtube.com/')
  assert.equal(seen[0].format, 'post')
  assert.equal(seen[0].text, 'Studio community test')
  const media = (ext: string) => {
    const id = randomUUID()
    app.store.addMedia({ id, kind: ext === '.png' ? 'photo' : 'video', size: 12, name: id + ext }, ext)
    writeFileSync(app.store.file(id), Buffer.alloc(12))
    return id
  }
  const draft = {
    ...blank('video'),
    title: 'regular',
    youtubeType: '普通视频',
    youtubeWeb: login.generation,
    platforms: ['youtube'],
    media: [media('.mov')],
  }
  const invalid = await call('check', { ...draft, youtubeType: 'Shorts' })
  assert(!invalid.ok)
  assert.match(invalid.errors.join(), /Shorts/)
  assert((await call('check', draft)).ok)
  const originalJob = await call('jobs', draft, 202)
  await Promise.all([...app.queue.tasks])
  await call('jobs', { ...draft, media: [media('.mp4')], title: 'short', youtubeType: 'Shorts' }, 202)
  await Promise.all([...app.queue.tasks])
  const photos = [media('.png'), media('.png')]
  const album = { ...draft, media: photos, kind: 'photo', title: '配图', body: '介绍', tags: ['测试'] }
  await call('jobs', album, 202)
  await Promise.all([...app.queue.tasks])
  assert.deepEqual(
    seen.map((x) => x.format),
    ['post', 'video', 'short', 'photo'],
  )
  assert.deepEqual(
    seen.at(-1)!.assets.map((a) => a.id),
    photos,
  )
  assert.equal(seen.at(-1)!.text, '配图\n介绍 #测试')
  assert(!(await call('check', { ...album, youtubeWeb: undefined })).ok)
  await call('jobs', { ...draft, youtubeWeb: randomUUID() }, 400)
  assert.equal(seen.length, 4)
  assert.equal(app.store.account('youtube').state, 'offline')
  const first = app.store.ledger.forJob(originalJob.id, 'youtube')
  assert.equal(first.state,'unknown')
  await call('deliveries/'+first.id+'/resolve',{version:first.version,result:'notSubmitted',reason:'未选择文件'})
  const entry = app.store.db.prepare('SELECT result FROM direct_results WHERE id=?').get(first.id+'-1')
  assert.equal(JSON.parse(String(entry?.result)).state,'failed')
  await call('jobs/'+originalJob.id+'/retry/youtube',{})
  await Promise.all([...app.queue.tasks])
  assert.equal(seen.length,5)
  assert.equal(app.store.ledger.forJob(originalJob.id,'youtube').attempt,2)
})

test('Studio video opens only the menu upload item and stops at an expired login before selecting any file',async(t)=>{
  const dir=mkdtempSync(join(tmpdir(),'geo-studio-upload-menu-'))
  const b=await launch()
  t.after(async()=>{await b.close();rmSync(dir,{recursive:true,force:true})})
  const p=await b.newPage()
  const path=join(dir,'test.mp4')
  writeFileSync(path,'test')
  const ctx={d:{format:'video',title:'新作',text:'',assets:[{kind:'video'}]},files:[{path}]} as Context
  const page = '<ytcp-header><button>创建</button></ytcp-header><button id="upload-icon" onclick="document.title=\'wrong\'">上传视频</button><div role="menu"><button role="menuitem" id="text-item-0" onclick="document.title=\'correct\'">上传视频</button></div><ytcp-uploads-dialog><input type="file"><div id="title-textarea"><div contenteditable="true">file</div></div></ytcp-uploads-dialog>'
  await p.route('**/*',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:page}))
  await p.goto('https://studio.youtube.com/')
  await prepareStudio(p,'youtube',ctx)
  assert.equal(await p.title(),'correct')
  assert.equal(await p.locator('#title-textarea').innerText(),'新作')
  await p.setContent(page+'<div role="dialog">你目前已退出登录</div>')
  await assert.rejects(prepareStudio(p,'youtube',ctx),/退出登录/)
  assert.equal(await p.locator('input').inputValue(),'')
})

test('YouTube composer fills the matched channel popup and the ordered multi-image dropzone only', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'geo-studio-composer-'))
  const b = await launch()
  t.after(async () => {
    await b.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  const ctx = await b.newContext()
  const page = await ctx.newPage()
  const id = 'UC' + 'p'.repeat(22)
  const url = 'https://www.youtube.com/channel/' + id + '/posts'
  const files = ['second.png', 'first.png'].map((name) => {
    const path = join(dir, name)
    writeFileSync(path, 'test')
    return { path }
  })
  await ctx.route('**/*', (r) =>
    r.fulfill({
      contentType: 'text/html; charset=utf-8',
      body:
        r.request().url() === url
          ? '<input type=file id="unrelated"><ytd-backstage-post-dialog-renderer style="display:block"><button id="placeholder-area" onclick="this.hidden=true;document.querySelector(\'ytd-commentbox\').hidden=false">写帖子</button><ytd-commentbox hidden><div style="min-height:22px" contenteditable=true id="contenteditable-root"></div></ytd-commentbox><div id="image-button"><button onclick="document.getElementById(\'dropzone\').hidden=false">图片</button></div><ytd-backstage-multi-image-select-renderer><div id="dropzone" hidden>添加图片<input type=file accept="image/*" multiple onchange="for(const x of this.files){const n=document.createElement(\'ytd-backstage-multi-image-thumbnail-renderer\');n.textContent=x.name;this.parentNode.append(n)}"></div></ytd-backstage-multi-image-select-renderer><button onclick="document.title=\'submitted\'">发布</button></ytd-backstage-post-dialog-renderer>'
          : '<ytcp-header><button id="create-icon">创建</button></ytcp-header><button onclick="document.title=\'wrong shortcut\'">创建帖子</button><a role="menuitem" href="' +
            url +
            '" target="_blank">发帖</a>',
    }),
  )
  await page.goto('https://studio.youtube.com/channel/' + id)
  const popup = await prepareStudio(page, 'youtube', {
    account: { id },
    d: { format: 'photo', text: '第一行\n第二行', assets: [{ kind: 'photo' }, { kind: 'photo' }] },
    files,
  } as Context)
  assert(popup && popup !== page)
  assert.notEqual(await page.title(), 'wrong shortcut')
  assert.equal(await popup.locator('#contenteditable-root').innerText(), '第一行\n第二行')
  assert.deepEqual(
    await popup.locator('ytd-backstage-multi-image-thumbnail-renderer').allTextContents(),
    ['second.png', 'first.png'],
  )
  assert.equal(await popup.locator('#unrelated').inputValue(), '')
  assert.notEqual(await popup.title(), 'submitted')
})
