import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, truncateSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { server } from '../src/server.ts'
import { BufferClient } from '../src/buffer.ts'
import {
  blank,
  listPlatforms,
  lengthFor,
  specFor,
  type Platform,
  type Draft,
  type Job,
} from '../src/shared.ts'
import { bufferAdapter } from '../src/platforms/index.ts'
import { launch } from '../src/browser.ts'
import { generateVariants } from '../src/ai.ts'

const token = 'fake-buffer-key-never-written'
const targets = listPlatforms(undefined, undefined, 'global').map((p) => p.id)
const settings = {
  youtubeType: '普通视频',
  youtubeCategory: '教育',
  youtubePrivacy: '私享',
  youtubeAudience: '不面向儿童',
  youtubeAI: '不含 AI 生成内容',
  tiktokAI: '不含 AI 生成内容',
  tiktokBrand: '非商业内容',
  instagramAI: '不含 AI 生成内容',
}
const channel = (p: Platform) => ({
  id: 'ch-' + p,
  organizationId: 'org',
  isDisconnected: false,
  isLocked: false,
  name: 'channel-' + p,
  displayName: 'Team',
  service: bufferAdapter(p).service,
  type: 'business',
  metadata: p === 'pinterest' ? { boards: [{ serviceId: 'board1', name: 'Places' }] } : null,
})
const connection = (p: Platform) => ({
  token,
  organizationId: 'org',
  channelId: 'ch-' + p,
  board: p === 'pinterest' ? 'board1' : undefined,
})
function harness(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'geo-global-'))
  const assets: string[] = []
  const inputs: Array<{
    channelId: string
    text: string
    metadata?: Record<string, unknown>
    assets: unknown[]
    mode: string
  }> = []
  const responses = {
    create: 'sent',
    sync: 'sent',
    wrong: false,
    assetError: false,
    redirect: false,
    expired: false,
  }
  const calls: string[] = []
  const fetchMock: typeof fetch = async (address, init) => {
    const url = String(address)
    const headers = new Headers(init?.headers)
    assert.equal(headers.get('Authorization'), 'Bearer ' + token)
    assert.equal(init?.redirect, 'error')
    calls.push(url)
    if (responses.expired) return new Response('', { status: 401 })
    if (url === 'https://uploads.buffer.com/uploads') {
      assert.match(headers.get('Upload-Metadata')!, /organizationId b3Jn/)
      assert.equal(headers.get('Tus-Resumable'), '1.0.0')
      if (!init?.body)
        return new Response(null, {
          status: 201,
          headers: { Location: responses.redirect ? 'https://example.net/uploads/id' : '/uploads/id' },
        })
      assert.equal(Number(headers.get('Upload-Length')), (init.body as Blob).size)
      const type = Buffer.from(headers.get('Upload-Metadata')!.split(' ')[1].split(',')[0], 'base64')
        .toString()
        .endsWith('.mp4')
        ? 'video'
        : 'image'
      assets.push(type)
      return Response.json(
        { id: 'asset' + assets.length, type, status: responses.assetError ? 'processing' : 'ready' },
        { status: 201 },
      )
    }
    if (url === 'https://uploads.buffer.com/uploads/id') {
      const off = Number(headers.get('Upload-Offset'))
      assert.equal(init?.method, 'PATCH')
      assert.equal((init?.body as Blob).size, off ? 1 : 48 * 1024 ** 2)
      if (!off)
        return new Response(null, { status: 204, headers: { 'Upload-Offset': String(48 * 1024 ** 2) } })
      assert.equal(off, 48 * 1024 ** 2)
      return Response.json({ id: 'large', type: 'video', status: 'ready' })
    }
    assert.equal(url, 'https://api.buffer.com')
    const {
      query,
      variables: { input },
    } = JSON.parse(String(init?.body))
    const ok = (data: unknown) => Response.json({ data })
    if (query.startsWith('query Organizations'))
      return ok({ account: { organizations: [{ id: 'org', name: 'Main' }] } })
    if (query.startsWith('query Channels'))
      return ok({
        channels: [
          ...targets.map(channel),
          { ...channel('x'), isLocked: true },
          { ...channel('instagram'), type: 'profile' },
          { ...channel('facebook'), type: 'group' },
        ],
      })
    if (query.startsWith('query Channel(')) return ok({ channel: channel(input.id.slice(3)) })
    if (query.startsWith('query Post('))
      return ok({
        post: {
          id: input.id,
          channelId: responses.wrong ? 'other' : input.id.slice(5),
          status: responses.sync,
        },
      })
    assert.match(query, /mutation Create/)
    assert.ok(!JSON.stringify(input).includes(token))
    inputs.push(input)
    if (responses.create === 'timeout') throw new Error('offline')
    if (responses.create === 'refused')
      return ok({ createPost: { __typename: 'InvalidInputError', message: 'invalid' } })
    return ok({
      createPost: {
        __typename: 'PostActionSuccess',
        post: {
          id: 'post-' + input.channelId,
          channelId: responses.wrong ? 'other' : input.channelId,
          status: responses.create,
        },
      },
    })
  }
  const buffer = new BufferClient(fetchMock, async (value, reverse) =>
    Buffer.from(value, reverse ? 'base64' : 'utf8').toString(reverse ? 'utf8' : 'base64'),
  )
  const { app, store, queue, start } = server(dir, 17497, undefined, undefined, buffer)
  start()
  t.after(async () => {
    await app.close()
    rmSync(dir, { force: true, recursive: true })
  })
  const req = (path: string, payload?: object, key = randomUUID()) =>
    app.inject({
      method: payload ? 'POST' : 'GET',
      url: '/api/' + path,
      payload,
      headers: {
        host: '127.0.0.1:17497',
        authorization: 'Bearer ' + readFileSync(join(dir, 'api-token'), 'utf8'),
        'idempotency-key': key,
      },
    })
  const connect = async (p: Platform) => {
    const a = await req('platforms/' + p + '/login', connection(p))
    assert.equal(a.statusCode, 200, a.body)
    assert.ok(!a.body.includes(token))
  }
  const media = (kind: 'photo' | 'video', size = 16) => {
    const id = randomUUID(),
      ext = kind === 'photo' ? '.png' : '.mp4'
    store.addMedia({ id, name: 'private' + ext, kind, size }, ext)
    writeFileSync(store.file(id), 'test')
    truncateSync(store.file(id), size)
    return id
  }
  const settle = async () => {
    while (queue.tasks.size) await Promise.all(queue.tasks)
  }
  async function job(body: object, key = randomUUID()) {
    const created = await req('jobs', body, key)
    assert.equal(created.statusCode, 202, created.body)
    await settle()
    const response = await req('jobs/' + created.json().id)
    assert.ok(!response.body.includes(token))
    return response.json() as Job
  }
  return { app, store, calls, inputs, assets, responses, req, connect, media, settle, job }
}
test('Buffer directory, target ownership and preflight stay local until explicitly connected', async (t) => {
  const { req, calls, connect, media, store } = harness(t)
  assert.equal(targets.length, 12)
  const directory = (await req('platforms?region=global&group=video')).json()
  assert.deepEqual(directory.regions, { cn: '国内', global: '海外' })
  assert.equal(Object.keys(directory.groups).length, 4)
  assert.deepEqual(
    directory.platforms.map((p: { id: string }) => p.id),
    ['youtube', 'tiktok'],
  )
  assert.equal(directory.accounts.length, 2)
  assert.equal((await req('platforms?region=invalid')).statusCode, 400)
  assert.equal((await req('platforms?group=global&region=cn')).statusCode, 400)
  assert.equal((await req('platforms?region=global&kind=video')).json().platforms.length, 11)
  const specs = (await req('options?group=video&region=global&kind=video')).json().specs
  assert.equal(specs.length, 2)
  assert.ok(
    specs.every(
      (item: { group: string; region: string }) => item.group === 'video' && item.region === 'global',
    ),
  )
  assert.equal((await req('platforms?group=global&kind=video')).json().platforms.length, 11)
  assert.equal((await req('platforms?group=global&kind=post')).json().platforms.length, 9)
  const video = {
    kind: 'video',
    platforms: ['youtube'],
    media: [media('video')],
    title: 'Title <>',
    body: 'Description',
  }
  const result = (await req('check', video)).json()
  assert.equal(result.ok, false)
  assert.match(result.errors.join(), /受众/)
  assert.match(result.errors.join(), /尖括号/)
  assert.equal(calls.length, 0)
  for (const p of ['facebook', 'instagram', 'pinterest', 'x'] as const) {
    const list = await req('platforms/' + p + '/channels', { token })
    assert.equal(list.json().channels.length, 1)
    assert.ok(!list.body.includes(token))
  }
  assert.equal((await req('platforms/x/login', connection('bluesky'))).statusCode, 422)
  assert.equal(
    (await req('platforms/pinterest/login', { ...connection('pinterest'), board: 'another' }))
      .statusCode,
    422,
  )
  await connect('youtube')
  assert.equal((await req('platforms/youtube/verify', {})).json().state, 'connected')
  assert.equal(store.account('youtube').session!.includes(token), false)
  assert.equal((await req('jobs', { ...video, title: 'abc' })).statusCode, 400)
  assert.equal(
    (
      await req('check', { ...video, ...settings, title: 'abc', media: [media('video', 1024 ** 3 + 1)] })
    ).json().ok,
    false,
  )
  assert.equal(store.history().length, 0)
})
test('all 12 networks and all declared formats use matching preview, uploaded assets and channel receipts', async (t) => {
  const { req, inputs, assets, connect, media, job } = harness(t)
  for (const p of targets) await connect(p)
  for (const kind of ['post', 'photo', 'video'] as const) {
    const platforms = listPlatforms(kind, undefined, 'global')
      .filter((p) => p.id !== 'youtube' || kind === 'video')
      .map((p) => p.id)
    const d = {
      ...settings,
      kind,
      platforms,
      media: kind === 'post' ? [] : [media(kind)],
      title: 'Garden',
      body: 'First day',
      tags: ['spring'],
    }
    const check = (await req('check', d)).json()
    assert.equal(check.ok, true, check.errors.join())
    if (kind === 'photo')
      assert.match(
        (await req('check', { ...d, media: [...d.media, media(kind)] })).json().errors.join(),
        /Pinterest 最多上传 1 张/,
      )
    if (kind === 'video') assert.equal(check.previews.x.youtubePrivacy, undefined)
    const key = randomUUID()
    const result = await job(d, key)
    assert.equal((await req('jobs', d, key)).json().id, result.id)
    assert.ok(
      result.deliveries.every((x) => x.state === 'accepted' && x.remoteId === 'post-ch-' + x.platform),
      JSON.stringify(result.deliveries),
    )
    for (const p of platforms) {
      const input = inputs.find((i) => i.channelId === 'ch-' + p)!
      assert.equal(input.mode, 'shareNow')
      assert.equal(input.text, check.captions[p])
      assert.equal(input.assets.length, d.media.length)
      if (p === 'youtube')
        assert.deepEqual(input.metadata?.youtube, {
          title: 'Garden',
          type: 'regularVideo',
          categoryId: '27',
          privacy: 'private',
          madeForKids: false,
          isAiGenerated: false,
        })
      if (p === 'pinterest')
        assert.deepEqual(input.metadata?.pinterest, { title: 'Garden', boardServiceId: 'board1' })
      if (p === 'instagram')
        assert.deepEqual(input.metadata?.instagram, {
          type: kind === 'photo' ? 'post' : 'reel',
          shouldShareToFeed: true,
          isAiGenerated: false,
        })
      if (p === 'googlebusiness') assert.deepEqual(input.metadata?.google, { type: 'whats_new' })
    }
    assert.equal(inputs.length, platforms.length)
    inputs.length = 0
  }
  assert.equal(assets.length, 22)
})
test('queued is not sent, unknown receipts cannot be retried, and refused posts stay distinct', async (t) => {
  const { req, connect, job, inputs, responses, store } = harness(t)
  await connect('x')
  const d = { kind: 'post', platforms: ['x'], body: 'Hello' }
  responses.create = 'scheduled'
  const j = await job(d)
  assert.equal(j.deliveries[0].state, 'forwarded')
  store.recover()
  assert.equal(store.job(j.id).deliveries[0].remoteId, 'post-ch-x')
  assert.equal((await req('jobs/' + j.id + '/retry/x', {})).statusCode, 409)
  const sync = 'jobs/' + j.id + '/sync/x'
  responses.wrong = true
  assert.equal((await req(sync, {})).statusCode, 422)
  responses.wrong = false
  assert.equal((await req(sync, {})).json().deliveries[0].state, 'accepted')
  assert.equal(inputs.length, 1)
  responses.create = 'timeout'
  const lost = await job({ ...d, body: 'Timeout example' })
  assert.equal(lost.deliveries[0].state, 'unknown')
  assert.equal((await req('jobs/' + lost.id + '/retry/x', {})).statusCode, 409)
  responses.create = 'refused'
  assert.equal((await job({ ...d, body: 'Refusal example' })).deliveries[0].state, 'failed')
  responses.create = 'error'
  assert.equal((await job({ ...d, body: 'Rejection example' })).deliveries[0].state, 'rejected')
  responses.expired = true
  assert.equal((await job({ ...d, body: 'Expiry example' })).deliveries[0].state, 'expired')
  assert.equal(store.account('x').state, 'expired')
})
test('media upload checks final readiness, chunk offsets and redirect destination', async (t) => {
  const { connect, job, inputs, responses, media } = harness(t)
  await connect('linkedin')
  const draft = {
    kind: 'video',
    title: 'Title',
    body: 'Body',
    platforms: ['linkedin'],
    media: [media('video')],
  }
  responses.assetError = true
  assert.equal((await job(draft)).deliveries[0].state, 'failed')
  responses.assetError = false
  draft.media = [media('video', 48 * 1024 ** 2 + 1)]
  responses.redirect = true
  assert.equal((await job(draft)).deliveries[0].state, 'failed')
  assert.equal(inputs.length, 0)
  responses.redirect = false
  assert.equal((await job(draft)).deliveries[0].state, 'accepted')
  assert.deepEqual(inputs[0].assets, [{ video: { id: 'large' } }])
})
test('network counts and model respect hashtags, emoji and owner-only settings', async () => {
  assert.equal(lengthFor(specFor('x', 'post'), '中文🥳'), 6)
  assert.equal(lengthFor(specFor('bluesky', 'post'), '👩‍💻'), 1)
  assert.equal(lengthFor(specFor('instagram', 'photo'), 'a\nb'), 4)
  assert.equal(lengthFor(specFor('linkedin', 'post'), 'https://example.com'), 24)
  const d: Draft = { ...blank('video'), ...settings, title: '春日', platforms: ['youtube'] }
  const out = await generateVariants(d, d.platforms, async (system, input, format) => {
    assert.match(system, /自然英文/)
    assert.doesNotMatch(JSON.stringify(format), /youtubeAudience|youtubeAI|youtubePrivacy/)
    assert.ok(!input.includes('私享'))
    return { title: 'Spring', body: 'Spring day', tags: ['spring'] }
  })
  assert.equal(out.draft.youtubePrivacy, '私享')
})
test(
  'Chrome connects a Buffer account, submits one post and checks the remote status',
  { timeout: 35000 },
  async (t) => {
    const { app, store, calls, inputs, settle, responses } = harness(t)
    const base = await app.listen({ host: '127.0.0.1', port: 17497 })
    const browser = await launch()
    t.after(() => browser.close())
    const p = await browser.newPage({ viewport: { width: 375, height: 850 } })
    p.setDefaultTimeout(8500)
    const click = (name: string) => p.getByRole('button', { name, exact: true }).click()
    await p.goto(base)
    const yt = p.locator('.platform').filter({ hasText: 'YouTube' })
    await yt.getByRole('button', { name: '选用写稿' }).click()
    await p.getByLabel(/YouTube 可见范围/).selectOption('私享')
    await yt.getByRole('button', { name: '移除选择' }).click()
    await yt.getByRole('button', { name: '选用写稿' }).click()
    assert.equal(await p.getByLabel(/YouTube 可见范围/).inputValue(), '')
    await click('AI 分平台写稿')
    await p.locator('#workflow > .flow-page:visible').getByLabel('作品描述').fill('Preview only')
    await p.locator('#workflow > .flow-page:visible').getByText('Preview only', { exact: true }).first().waitFor()
    await click('取消')
    assert.equal(calls.length, 0)
    await click('平台账号')
    assert.equal(await p.locator('.directory .platform-group').count(), 4)
    assert.equal(await p.locator('#about-buffer').count(), 0)
    await p.getByLabel('筛选地区').selectOption('global')
    assert.equal(await p.locator('.manage').count(), 12)
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await p
      .locator('.manage')
      .filter({ hasText: 'Bluesky' })
      .getByRole('button', { name: '连接 Buffer' })
      .click()
    assert.equal(calls.length, 0)
    await p.getByRole('link', { name: 'Buffer API 设置' }).waitFor()
    await p.getByText(/文案和素材将上传至 Buffer/).waitFor()
    await p.getByLabel('Buffer API 密钥').fill(token)
    await click('读取渠道')
    await p.getByLabel('选择渠道').selectOption('0')
    await click('确认连接')
    await p.getByText('已连接 Bluesky').waitFor()
    assert.ok(
      !(await p.evaluate((v) => JSON.stringify([localStorage, sessionStorage]).includes(v), token)),
    )
    assert.equal(store.history().length, 0)
    await click('内容发布')
    await click('动态')
    await click('全选已登录')
    await p.locator('.compose textarea').fill('Hello world')
    await p.getByText(/将通过 Buffer 发送/).waitFor()
    responses.create = 'sending'
    await click('发布到 1 个平台')
    await p.getByText('Hello world', { exact: false }).first().waitFor()
    await settle()
    await click('刷新')
    await click('查询回执')
    await p.getByText(/1 \/ 1 个平台已接收/).waitFor()
    assert.equal(inputs.length, 1)
  },
)
