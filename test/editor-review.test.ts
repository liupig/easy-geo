import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { server } from '../src/server.ts'
import { launch } from '../src/browser.ts'
import { EditorReviews } from '../src/direct/review.ts'
import { waitForStudio } from '../src/direct/youtube-login.ts'
import type { Page } from 'playwright-core'

const channel = 'UC' + 'a'.repeat(22)
const address = 'https://www.youtube.com/channel/' + channel + '/posts'
async function fixture(page: Page) {
  await page.route('**/*', (r) =>
    r.request().url() === address
      ? r.fulfill({
          contentType: 'text/html',
          body: '<main style="margin:90px">Private feed</main><ytd-backstage-post-dialog-renderer style="display:block;margin-left:90px;width:550px;height:200px"><button style="width:100%;height:100%" onclick="this.textContent=String(Number(this.textContent)+1)">0</button></ytd-backstage-post-dialog-renderer>',
        })
      : r.abort(),
  )
  await page.goto(address)
}

test('Studio follows only its own optional recommendation link and still checks the channel', async (t) => {
  const b = await launch()
  t.after(() => b.close())
  const page = await b.newPage()
  const home = 'https://studio.youtube.com/'
  let target = 'https://example.invalid/'
  await page.route('**/*', (r) => {
    const url = r.request().url()
    if (url === home)
      return r.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: '<main>你使用的是不受支持的浏览器</main><a href="' + target + '">跳至 YOUTUBE 工作室</a>',
      })
    if (url === home + '?next')
      return r.fulfill({
        contentType: 'text/html',
        body:
          '<ytcp-header><button id="create-icon">Create</button></ytcp-header><script>history.replaceState({}, "", "/channel/' +
          channel +
          '")</script>',
      })
    return r.abort()
  })
  await page.goto(home)
  await assert.rejects(waitForStudio(page), /未能在后台打开/)
  assert.equal(page.url(), home)
  target = home + '?next'
  await page.goto(home)
  assert.equal((await waitForStudio(page, channel)).id, channel)
  await page.goto(home)
  await assert.rejects(waitForStudio(page, 'another'), /频道不同/)
})

test('review is bound to one task, channel, frame and editor; replay or sign-in is refused', async (t) => {
  const b = await launch()
  t.after(() => b.close())
  const p = await b.newPage()
  await fixture(p)
  const hub = new EditorReviews(),
    id = randomUUID()
  const r = {
    id,
    network: 'youtube',
    format: 'post',
    label: 'creator',
    state: 'sending',
    updated: Date.now(),
    ids: [],
    message: '',
  } as const
  assert.throws(() => hub.present({ ...r, ids: [] }, 'youtube', p, 'wrong'), /变化/)
  hub.present({ ...r, ids: [] }, 'youtube', p, channel)
  const { frame } = await hub.handle(id, { type: 'frame' })
  assert.ok(frame)
  const click = { type: 'click', frame, x: 0.5, y: 0.5 }
  await assert.rejects(hub.handle('other', click))
  await assert.rejects(hub.handle(id, { ...click, x: -1 }))
  await hub.handle(id, click)
  assert.equal(await p.locator('button').innerText(), '1')
  await assert.rejects(hub.handle(id, click), /变化/)
  await p.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<input type="password">')
  })
  await assert.rejects(hub.handle(id, { type: 'frame' }), /变化/)
  await p.evaluate(() => {
    document.querySelector('input')!.remove()
    history.pushState({}, '', '/account')
  })
  await assert.rejects(hub.handle(id, { type: 'frame' }), /变化/)
  await hub.handle(id, { type: 'finish' })
  assert.equal(p.isClosed(), true)
  assert.equal(hub.list().length, 0)
})

test(
  'workbench displays the prepared editor inline and never opens a popup or claims manual success',
  { timeout: 45000 },
  async (t) => {
    const b = await launch()
    const page = await b.newPage({ viewport: { width: 1350, height: 900 } })
    const native = await b.newPage({ viewport: { width: 1440, height: 980 } })
    await fixture(native)
    const dir = mkdtempSync(join(tmpdir(), 'geo-review-')),
      port = 17896
    const svc = server(dir, port, undefined, undefined, undefined, {
      protect: async (s) => s,
      browser: {
        login: async () => ({ state: 'fake', account: { id: channel, label: 'Private fixture' } }),
        verify: async (_, v) => v,
        async post(_, ctx) {
          ctx.begin()
          const closed = native.waitForEvent('close', { timeout: 30000 })
          ctx.present!(native)
          await closed
          return { state: 'manual', message: 'manual check' }
        },
        close: async () => {
          await native.close().catch(() => {})
        },
      },
    })
    t.after(async () => {
      await svc.app.close()
      await b.close()
      rmSync(dir, { force: true, recursive: true, maxRetries: 3 })
    })
    const host = '127.0.0.1:' + port
    await svc.app.listen({ host: '127.0.0.1', port })
    const headers = {
      host,
      authorization: 'Bearer ' + readFileSync(join(dir, 'api-token'), 'utf8').trim(),
    }
    const login = await svc.app.inject({
      method: 'POST',
      url: '/api/direct/youtube/browser',
      headers,
      payload: {},
    })
    const key = randomUUID()
    const response = await svc.app.inject({
      method: 'POST',
      url: '/api/direct/youtube/publish',
      headers: { ...headers, 'idempotency-key': key },
      payload: {
        generation: login.json().generation,
        draft: { format: 'post', text: 'fixture only', assets: [] },
      },
    })
    assert.equal(response.statusCode, 202, response.body)
    assert.equal(
      (
        await svc.app.inject({
          method: 'POST',
          url: '/api/direct/results/' + key + '/editor',
          headers,
          payload: { type: 'frame' },
        })
      ).statusCode,
      403,
    )
    const issues: string[] = []
    page.on('pageerror', (e) => issues.push(e.message))
    page.on('popup', () => issues.push('popup'))
    page.on('dialog', (d) => {
      issues.push('dialog')
      void d.dismiss()
    })
    page.setDefaultTimeout(10000)
    await page.goto('http://' + host)
    const box = page.getByRole('region', { name: '待你确认' })
    await box.getByRole('button', { name: /查看并确认/ }).click()
    const img = box.getByRole('img', { name: '当前投稿的官网编辑器' })
    await img.waitFor()
    await img.evaluate((el) => (el as HTMLImageElement).decode())
    await img.click()
    await native.getByRole('button', { name: '1' }).waitFor()
    await native.locator('button').evaluate((el) => {
      el.textContent = '发布'
      el.onclick = () => el.remove()
    })
    await box.getByRole('button', { name: '刷新画面' }).click()
    await box.locator('.editor-view[aria-busy="false"] img').waitFor()
    await img.click()
    await box.getByRole('status').filter({ hasText: '正在核对 YouTube' }).waitFor()
    assert.equal(await img.count(), 0)
    assert.equal((await box.innerText()).includes('操作未执行'), false)
    await box.getByRole('button', { name: '结束核对' }).click()
    await box.getByRole('button', { name: '确认结束' }).click()
    await box.waitFor({ state: 'hidden' })
    const result = await svc.app.inject({ method: 'GET', url: '/api/direct/results/' + key, headers })
    assert.equal(result.json().state, 'manual')
    assert.deepEqual(issues, [])
  },
)
