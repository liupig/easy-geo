import { receipt } from '../src/platforms/tools.ts'
import { douyin } from '../src/platforms/douyin.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { launch, publishPage } from '../src/browser.ts'
import { blank } from '../src/shared.ts'
import { resolve } from 'node:path'
import { EventEmitter, once } from 'node:events'
import {
  videoResult,
  addBiliTags,
  waitDouyinChecks,
  observePublish,
} from '../src/platforms/videoChecks.ts'
import { StepError } from '../src/platforms/tools.ts'

test('Bilibili waits for each asynchronous tag and never counts suggested tags as selected', async (t) => {
  const browser = await launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.setContent(`<div><div id="selected"></div><input placeholder="添加标签"><div>还可以添加10个标签</div><div>推荐标签</div><div>旅行</div><div>拒绝</div></div>
      <script>
      const el=document.querySelector('input')
      let pending=false
      el.onkeydown=e=>{
        if(e.key!=='Enter'||pending||el.value==='拒绝')return
        pending=true
        const text=el.value
        setTimeout(()=>{
          const chip=document.createElement('div')
          chip.innerText=text
          document.querySelector('#selected').append(chip)
          el.value=''
          pending=false
        },180)
      }
      </script>`)
  await addBiliTags(page.locator('input'), ['旅行', '沿江', '日落'])
  assert.deepEqual(await page.locator('#selected div').allInnerTexts(), ['旅行', '沿江', '日落'])
  await assert.rejects(addBiliTags(page.locator('input'), ['拒绝'], 350), /未确认标签/)
})
test('Douyin waits for work and covers independently and stops when there is an explicit block', async (t) => {
  const browser = await launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.setContent('<div>封面检测中20%</div><div>检测中3%</div>')
  await assert.rejects(waitDouyinChecks(page, 500), /仍在上传或检测/)
  await page.setContent('<div>封面检测通过</div><div>检测中88%</div>')
  await assert.rejects(waitDouyinChecks(page, 500), /仍在上传或检测/)
  await page.setContent('<div>封面检测通过</div><div>作品未见异常</div>')
  await waitDouyinChecks(page, 3000)
  await page.setContent('<div>封面上传失败</div>')
  await assert.rejects(waitDouyinChecks(page, 800), /未提交/)
})
test('HTTP 200 and a cover upload are not receipts, but a service error or a real work ID is actionable', () => {
  assert.equal(videoResult('bilibili', '/x/vu/web/cover/up', { code: 0, data: { aid: 42 } }), undefined)
  const path = '/x/vu/web/add/v3'
  assert.equal(videoResult('bilibili', path, { code: 0 }), undefined)
  assert.match(
    videoResult('bilibili', path, { code: 137022, message: '投稿过于频繁，请稍后再试' })!.error!,
    /137022.*投稿过于频繁/,
  )
  assert.equal(videoResult('bilibili', path, { code: 0, data: { aid: 1234 } })?.ok, true)
  assert.equal(
    videoResult('douyin', '/web/api/media/aweme/create_v2/', {
      status_code: 0,
      aweme: { aweme_id: '1234' },
    })?.ok,
    true,
  )
  assert.equal(
    videoResult('douyin', '/aweme/v1/open/publish/limit_app_groups/', { status_code: 0 }),
    undefined,
  )
})
test('capture a fast platform rejection even if the editor never shows an alert', async (t) => {
  const browser = await launch()
  t.after(() => browser.close())
  const p = await browser.newPage()
  await p.route('**/*', (r) =>
    r.fulfill(
      r.request().method() === 'POST'
        ? { json: { code: 137022, message: '投稿过于频繁' } }
        : { contentType: 'text/html', body: '<html>mock editor</html>' },
    ),
  )
  await p.goto('https://member.bilibili.com/fixture')
  const emitter = p as typeof p & { listenerCount(type: string): number }
  const before = emitter.listenerCount('response')
  await assert.rejects(
    observePublish(
      p,
      'bilibili',
      async () => {
        await p.evaluate(async () => {
          await (await fetch('/x/vu/web/add/v3', { method: 'POST' })).text()
        })
      },
      async () => {
        await new Promise((r) => setTimeout(r, 500))
        throw new StepError('timeout')
      },
    ),
    /137022/,
  )
  assert.equal(emitter.listenerCount('response'), before)
})

test('Douyin QR prompt stays visible while the owner verifies and then observes receipt without clicking again', async (t) => {
  const browser = await launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route('**/*', (r) =>
    r.fulfill({
      contentType: 'text/html;charset=utf-8',
      body: '<div>为保障账号安全，请使用「抖音 APP」扫码验证，以确保为本人操作</div>',
    }),
  )
  await page.goto('https://creator.douyin.com/creator-micro/content/post/video')
  const messages: string[] = []
  const pending = receipt(page, douyin, page.url(), 900, undefined, (m) => messages.push(m))
  await page.waitForTimeout(1200)
  assert.equal(messages.length, 1)
  assert.match(messages[0], /抖音 App/)
  await page.setContent('<div>发布成功</div>')
  await pending
})

test(
  'Douyin detects the QR prompt in a separate frame after an inconclusive HTTP 200 and clicks only once',
  { timeout: 20000 },
  async (t) => {
    const browser = await launch()
    t.after(() => browser.close())
    const page = await browser.newPage({ serviceWorkers: 'block' })
    let clicks = 0
    await page.route('**/*', (r) => {
      const path = new URL(r.request().url()).pathname
      const contentType = 'text/html;charset=utf-8'
      if (path === '/web/api/media/aweme/create_v2/') {
        clicks++
        return r.fulfill({ json: {} })
      }
      if (path === '/verify')
        return r.fulfill({
          contentType,
          body: '<div>为保障账号安全，请使用<b>「抖音 App」</b> 扫码验证，以确保为本人操作</div>',
        })
      if (r.request().url() !== douyin.url) return r.abort()
      return r.fulfill({
        contentType,
        body: `
      <input type="file" accept="video/mp4"><span>上传成功</span>
      <input placeholder="填写标题"><div contenteditable="true" class="zone-container"></div>
      <button onclick="fetch('/web/api/media/aweme/create_v2/', {method:'POST'}).then(() => document.querySelector('iframe').hidden=false)">发布</button>
      <iframe hidden src="/verify"></iframe><output></output>`,
      })
    })
    await page.goto(douyin.url)
    const stages = new EventEmitter()
    const verifying = once(stages, 'verifying')
    let commits = 0
    const result = publishPage(
      page,
      'douyin',
      { ...blank('video'), title: '标题', body: '视频说明' },
      [resolve('web/icons/zhihu.png')],
      () => commits++,
      (_, state) => stages.emit(state),
    )
    assert.deepEqual(await Promise.race([result, verifying]), [])
    const submitting = once(stages, 'submitting')
    await page.locator('iframe').evaluate((el) => el.remove())
    assert.deepEqual(await Promise.race([result, submitting]), [])
    await page.locator('output').evaluate((el) => (el.textContent = '发布成功'))
    await result
    assert.equal(clicks, 1)
    assert.equal(commits, 1)
  },
)

test(
  'Douyin keeps listening after a QR challenge response and stops notices on a real work ID',
  { timeout: 10000 },
  async (t) => {
    const browser = await launch()
    t.after(() => browser.close())
    const page = await browser.newPage()
    let verified = false
    await page.route('**/*', (r) => {
      if (r.request().method() !== 'POST')
        return r.fulfill({ contentType: 'text/html', body: '<div></div>' })
      return r.fulfill({
        json: verified
          ? { status_code: 0, item_id: '1234' }
          : { status_code: 1, status_msg: '请使用「抖音 APP」扫码验证' },
      })
    })
    await page.goto(douyin.url)
    const send = () =>
      page.evaluate(async () => {
        await (await fetch('/web/api/media/aweme/create_v2/', { method: 'POST' })).text()
      })
    const states: string[] = []
    const stages = new EventEmitter()
    const verifying = once(stages, 'verifying')
    const result = observePublish(page, 'douyin', send, (watch) =>
      receipt(
        page,
        douyin,
        page.url(),
        1500,
        undefined,
        (_, state) => {
          states.push(state)
          stages.emit(state)
        },
        watch,
      ),
    )
    assert.deepEqual(await Promise.race([result, verifying]), [])
    verified = true
    // Simulate the platform finishing verification and returning its own final response.
    await send()
    await result
    await page.waitForTimeout(600)
    assert.deepEqual(states, ['verifying'])
  },
)

test('Douyin ignores QR instructions in the draft, times out explicitly and never treats dismissal as a receipt', async (t) => {
  const browser = await launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  const prompt = '请使用「抖音 APP」扫码验证'
  await page.route('**/*', (r) =>
    r.fulfill({
      contentType: 'text/html;charset=utf-8',
      body: '<div contenteditable="true">' + prompt + '</div>',
    }),
  )
  await page.goto(douyin.url)
  const adapter = { ...douyin, verification: { ...douyin.verification!, timeout: 750 } }
  await assert.rejects(
    receipt(page, adapter, page.url(), 350, undefined, () => assert.fail('editor text')),
    /未收到明确/,
  )
  await page.setContent('<div>' + prompt + '</div>')
  await assert.rejects(receipt(page, adapter, page.url(), 350), /扫码验证超时.*避免重复发布/)
  const states: string[] = []
  const pending = receipt(page, adapter, page.url(), 350, undefined, (_, state) => {
    states.push(state)
    if (state === 'verifying') void page.setContent('<div>请等待</div>')
  })
  await assert.rejects(pending, /扫码提示已关闭.*未取得投稿回执/)
  assert.deepEqual(states, ['verifying', 'submitting'])
})
