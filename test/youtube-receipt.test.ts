import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { launch } from '../src/browser.ts'
import { EditorReviews } from '../src/direct/review.ts'
import { publicVideoRow, reviewYouTube, uploadedVideo } from '../src/direct/youtube-receipt.ts'

const channel = 'UC' + 'y'.repeat(22)
const origin = 'https://studio.youtube.com'
const studio = origin + '/channel/' + channel
const video = 'abc12345-_z'
const account = { id: channel, label: 'Example channel' }

test('only an unambiguous Studio video URL identifies an upload', () => {
  for (const prefix of ['youtu.be/', 'youtube.com/shorts/', 'www.youtube.com/watch?v=']) {
    assert.equal(uploadedVideo('https://' + prefix + video), video)
  }
  assert.equal(uploadedVideo('https://youtu.be/' + video + 'x'), undefined)
  assert.equal(uploadedVideo('https://example.org/' + video), undefined)
  assert.equal(uploadedVideo('https://youtu.be/' + video + ' https://youtu.be/other-id123'), undefined)
})

test('a Studio review follows its own dialog across steps, masks the overlay and observes Done', async (t) => {
  const b = await launch(true)
  t.after(() => b.close())
  const page = await b.newPage()
  await page.route('**/*', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body:
        '<ytcp-uploads-dialog><div role="dialog" style="width:600px;height:400px"><div id="title-textarea">title</div>' +
        '<div id="step-badge-3"></div><button id="next-button">Next</button></div></ytcp-uploads-dialog>',
    }),
  )
  await page.goto(studio)
  const id = randomUUID(),
    hub = new EditorReviews()
  const calls: (boolean | undefined)[] = []
  hub.present(
    {
      id,
      state: 'sending',
      network: 'youtube',
      format: 'short',
      ids: [],
      updated: Date.now(),
      label: account.label,
      message: '',
    },
    'youtube',
    page,
    channel,
    (done) => calls.push(done),
  )
  assert.ok((await hub.handle(id, { type: 'frame' })).jpeg)
  await page.locator('[role=dialog]').evaluate((el) => {
    el.innerHTML =
      '<div id="step-badge-3"></div><button style="width:100%;height:100%" id="done-button"><span>发布</span></button>'
  })
  const { frame } = await hub.handle(id, { type: 'frame' })
  const reply = await hub.handle(id, { type: 'click', frame, x: 0.5, y: 0.5 })
  assert.equal(reply.checking, true)
  assert.deepEqual(calls, [true])
  await page.evaluate(() =>
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div role="dialog" style="position:fixed;inset:0">分享链接</div>',
    ),
  )
  await assert.rejects(hub.handle(id, { type: 'frame' }), /变化/)
})

test('the Studio list must confirm channel, format, id, title and public status', async (t) => {
  const b = await launch(true)
  t.after(() => b.close())
  const page = await b.newPage()
  await page.route('**/*', (r) =>
    r.fulfill({
      contentType: 'text/html; charset=utf-8',
      body:
        '<ytcp-video-row style="display:block"><a href="/video/' +
        video +
        '/edit">Specific title</a><div id="visibility">公开</div></ytcp-video-row>',
    }),
  )
  await page.goto(studio + '/videos/upload')
  const verify = () => publicVideoRow(page, channel, video, 'Specific title', false)
  assert.equal(await verify(), true)
  assert.equal(await publicVideoRow(page, channel, video, 'Specific title', true), false)
  assert.equal(await publicVideoRow(page, channel, video, 'Specific', false), false)
  assert.equal(await publicVideoRow(page, channel, 'other-id123', 'Specific title', false), false)
  assert.equal(await publicVideoRow(page, 'other', video, 'Specific title', false), false)
  for (const state of ['草稿', '私享', 'Unlisted', 'Processing', '审核中']) {
    await page.locator('#visibility').evaluate((el, value) => {
      el.textContent = value
    }, state)
    assert.equal(await verify(), false)
  }
})

test(
  'an existing post or an incorrect attachment count cannot acknowledge a new community post',
  { timeout: 18000 },
  async (t) => {
    const b = await launch(true)
    t.after(() => b.close())
    const page = await b.newPage()
    const card = (id: string, n: number) =>
      '<ytd-backstage-post-renderer style="display:block"><a id="author-text" href="/post/Ug' +
      id.repeat(20) +
      '">Example channel</a><div id="content-text">post body</div>' +
      '<ytd-backstage-image-renderer></ytd-backstage-image-renderer>'.repeat(n) +
      '</ytd-backstage-post-renderer>'
    await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: card('a', 2) }))
    await page.goto('https://www.youtube.com/channel/' + channel + '/posts')
    const found: string[] = []
    const result = reviewYouTube(page, {
      account,
      d: {
        format: 'photo',
        text: 'post body',
        assets: [
          { kind: 'photo', id: randomUUID() },
          { kind: 'photo', id: randomUUID() },
        ],
      },
      record(id) {
        found.push(id)
      },
      begin() {},
      present(_, cb) {
        cb?.()
      },
    })
    await page.evaluate((html) => document.body.insertAdjacentHTML('beforeend', html), card('b', 1))
    await page.waitForTimeout(1200)
    assert.deepEqual(found, [])
    await page.evaluate((html) => document.body.insertAdjacentHTML('beforeend', html), card('c', 2))
    assert.equal((await result).state, 'accepted')
    assert.deepEqual(found, ['Ug' + 'c'.repeat(20)])
  },
)
