import { receipt } from '../src/platforms/tools.ts'
import { douyin } from '../src/platforms/douyin.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { launch } from '../src/browser.ts'
import {
  videoResult,
  addBiliTags,
  waitDouyinChecks,
  observeVideo,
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
    observeVideo(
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
  const pending = receipt(page, douyin, page.url(), 900, (m) => messages.push(m))
  await page.waitForTimeout(1200)
  assert.equal(messages.length, 1)
  assert.match(messages[0], /抖音 App/)
  await page.setContent('<div>发布成功</div>')
  await pending
})
