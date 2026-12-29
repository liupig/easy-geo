import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import { server } from '../src/server.ts'
import { launch } from '../src/browser.ts'
import { listPlatforms } from '../src/catalog.ts'
import { Http, accepted, type Context } from '../src/direct/http.ts'
import { OAuth } from '../src/direct/auth.ts'
import {
  formats,
  mediaSpec,
  networks,
  useBrowser,
  type DirectDraft,
  type DirectResult,
  type Format,
  type Network,
} from '../src/direct/catalog.ts'
import { fillComposer, WebLogin } from '../src/direct/browser.ts'
import { loopbackRedirect } from '../src/direct/relay.ts'
import { home, readStudioAccount, prepareStudio } from '../src/direct/web-sites.ts'
import { validateDirect, draftSchema } from '../src/direct/validate.ts'

const token = 'fake-token-never-expose-0000'
const testPort = 17621
function setting(t: TestContext, name: string, value?: string) {
  const old = process.env[name]
  if (value === undefined) delete process.env[name]
  else process.env[name] = value
  t.after(() => {
    if (old === undefined) delete process.env[name]
    else process.env[name] = old
  })
}
function mock() {
  const calls: { url: string; body: any }[] = []
  const control = {
    failSecond: false,
    wrongUser: false,
    timeout: false,
    asyncStatus: 'PUBLISH_COMPLETE',
    postCount: 0,
    multi: false,
  }
  const net = new Http(
    async (input, init) => {
      const url = new URL(String(input)),
        h = url.hostname,
        path = url.pathname
      const b = init?.body
      const body =
        typeof b === 'string'
          ? JSON.parse(b)
          : b instanceof URLSearchParams || b instanceof FormData
            ? Object.fromEntries(b)
            : b
      calls.push({ url: url.href, body })
      const id = String(100000 + calls.length)
      const ok = (v: unknown) => Response.json(v)
      if (
        h === 'oauth2.googleapis.com' ||
        (h === 'www.linkedin.com' && path === '/oauth/v2/accessToken') ||
        (h === 'graph.facebook.com' && path.endsWith('/oauth/access_token'))
      )
        return ok({ access_token: token, expires_in: 3600 })
      if (h === 'mybusinessaccountmanagement.googleapis.com')
        return ok({ accounts: [{ name: 'accounts/1', accountName: 'Group' }] })
      if (h === 'mybusinessbusinessinformation.googleapis.com' && path.endsWith('/locations'))
        return ok({ locations: [{ name: 'locations/2', title: 'Cafe' }] })
      if (h === 'api.x.com') {
        if (path === '/2/users/me')
          return ok({ data: { id: control.wrongUser ? '222' : '111', username: 'test-x' } })
        if (path === '/2/tweets') {
          control.postCount++
          if (control.timeout) throw Error('testing transport failure')
          if (body.reply && control.failSecond) return new Response('', { status: 403 })
          return ok({ data: { id } })
        }
        if (path.includes('media/upload')) return ok({ data: { id: 'media' } })
        if (path.includes('oauth2/token')) return ok({ access_token: token, expires_in: 3600 })
      }
      if (h === 'www.googleapis.com') {
        if (path.endsWith('/channels'))
          return ok({ items: [{ id: 'channel', snippet: { title: 'YT' } }] })
        if (path.startsWith('/upload/'))
          return new Response(null, { headers: { Location: 'https://www.googleapis.com/session' } })
        const yt = {
          id: 'v1',
          snippet: { channelId: 'channel' },
          status: {
            uploadStatus: path === '/session' ? 'uploaded' : 'processed',
            privacyStatus: 'private',
          },
        }
        return ok(path === '/session' ? yt : { items: [yt] })
      }
      if (h === 'mybusinessbusinessinformation.googleapis.com')
        return ok({ name: 'locations/2', title: 'Cafe' })
      if (h === 'mybusiness.googleapis.com')
        return ok({ name: 'accounts/1/locations/2/localPosts/' + id, state: 'LIVE' })
      if (h === 'open.tiktokapis.com') {
        if (path.includes('/user/info/'))
          return ok({ data: { user: { open_id: 'tk', display_name: 'Creator' } } })
        if (path.endsWith('creator_info/query/'))
          return ok({ data: { privacy_level_options: ['SELF_ONLY'], max_video_post_duration_sec: 100 } })
        if (path.endsWith('init/'))
          return ok({ data: { publish_id: id, upload_url: 'https://upload.test/video' } })
        if (path.endsWith('/status/fetch/')) return ok({ data: { status: control.asyncStatus } })
      }
      if (h === 'upload.test') return new Response(null, { status: 201 })
      if (h === 'graph.facebook.com') {
        if (path.endsWith('/me/accounts'))
          return ok({
            data: [
              { id: '123', name: 'First page' },
              ...(control.multi ? [{ id: '456', name: 'Other page' }] : []),
            ],
          })
        if (path.endsWith('/456')) return ok({ id: '456', access_token: token })
        if (path.endsWith('/me'))
          return ok({ id: control.multi ? '456' : 'page', name: 'fb', category: 'company' })
        return ok({ id })
      }
      if (h === 'graph.instagram.com' || h === 'graph.threads.com') {
        if (path.endsWith('/me')) return ok({ id: '123', username: h })
        if (url.searchParams.has('fields')) return ok({ status: 'FINISHED', status_code: 'FINISHED' })
        return ok({ id })
      }
      if (h === 'api.linkedin.com') {
        if (path.endsWith('/userinfo')) return ok({ sub: '42', name: 'LI' })
        if (path.endsWith('/posts'))
          return new Response(null, { status: 201, headers: { 'x-restli-id': 'urn:li:share:' + id } })
        if (url.searchParams.get('action') === 'finalizeUpload')
          return new Response(null, { status: 200 })
        if (path.startsWith('/rest/videos/')) return ok({ id: 'urn:li:video:1', status: 'AVAILABLE' })
        const uploadUrl = 'https://www.linkedin.com/media'
        return ok({
          value: {
            image: 'urn:li:image:1',
            video: 'urn:li:video:1',
            document: 'urn:li:document:1',
            uploadUrl,
            uploadInstructions: [{ firstByte: 0, lastByte: 15, uploadUrl }],
            uploadToken: '',
          },
        })
      }
      if (h === 'www.linkedin.com') return new Response(null, { headers: { etag: '"part1"' } })
      if (h === 'api.pinterest.com') {
        if (path.endsWith('user_account')) return ok({ id: '123', username: 'pin' })
        if (path.includes('/boards/')) return ok({ id: '567' })
        if (path.endsWith('media'))
          return ok({
            media_id: 'vid',
            upload_url: 'https://upload.test/pin',
            upload_parameters: { policy: 'ok' },
          })
        if (path.endsWith('vid')) return ok({ status: 'succeeded' })
        if (path.endsWith('/pins')) return ok({ id, board_id: '567' })
      }
      if (h === 'bsky.social') {
        if (path.endsWith('createSession') || path.endsWith('refreshSession'))
          return ok({
            accessJwt: token,
            refreshJwt: 'refresh',
            didDoc: { service: [{ id: '#atproto_pds', serviceEndpoint: 'https://pds.test' }] },
          })
        if (path.endsWith('getSession')) return ok({ did: 'did:plc:123', handle: 'user.bsky.social' })
        if (path.endsWith('getServiceAuth')) return ok({ token: 'video-authorization' })
        if (path.endsWith('uploadBlob')) return ok({ blob: { ref: { $link: 'cid' } } })
        return ok({ uri: 'at://did:plc:123/app.bsky.feed.post/' + id, cid: 'cid' + id })
      }
      if (h === 'video.bsky.app') return ok({ jobStatus: { blob: { ref: { $link: 'b' } } } })
      if (path === '/api/v1/accounts/verify_credentials')
        return ok({ id: 'userId', username: 'mastodon' })
      if (path === '/api/v2/instance')
        return ok({ configuration: { statuses: { max_characters: 600 } } })
      if (path === '/api/v2/media') return ok({ id, url: 'https://cdn.test/ok' })
      if (path === '/api/v1/statuses')
        return ok({ id, account: { id: 'userId' }, url: 'https://mastodon.social/@user/' + id })
      throw Error('unexpected endpoint ' + h + path)
    },
    async () => {},
  )
  return { net, calls, control }
}
function harness(t: TestContext) {
  const { net, calls, control } = mock()
  const dir = mkdtempSync(join(tmpdir(), 'easy-geo-direct-'))
  const webCalls: string[] = []
  const s = server(dir, testPort, undefined, undefined, {
    net,
    protect: async (v, decrypt) =>
      decrypt ? Buffer.from(v, 'base64').toString() : Buffer.from(v).toString('base64'),
    probe: async () => ({ duration: 10, portrait: true }),
    browser: {
      verify: async (_, state) => state,
      login: async (p) => ({ state: 'fake-browser-state', account: { id: p, label: p } }),
      post: async (p, c) => {
        webCalls.push(p + '-' + c.d.format)
        c.begin()
        if (p === 'facebook' || (p === 'youtube' && ['photo', 'post'].includes(c.d.format)))
          return { state: 'manual', message: 'manual' }
        c.record('c-123')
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
    host: '127.0.0.1:' + testPort,
    authorization: 'Bearer ' + readFileSync(join(dir, 'api-token'), 'utf8').trim(),
  }
  async function call(path: string, payload?: object, key?: string, status?: number) {
    const r = await s.app.inject({
      url: '/api/direct' + path,
      method: payload ? 'POST' : 'GET',
      headers: { ...headers, ...(key ? { 'idempotency-key': key } : {}) },
      payload,
    })
    if (status) assert.equal(r.statusCode, status, r.body)
    else assert.ok(r.statusCode < 300, path + ' ' + r.body)
    assert.ok(!r.body.includes(token))
    return r.json()
  }
  async function wait(id: string): Promise<DirectResult> {
    for (let i = 0; i < 100; i++) {
      const r = await call('/results/' + id)
      if (!['sending', 'preparing'].includes(r.state)) return r
      await pause(10)
    }
    throw Error('did not finish')
  }
  const ids = { photo: randomUUID(), video: randomUUID(), document: randomUUID() }
  for (const kind of ['photo', 'video', 'document'] as const) {
    const ext = kind === 'photo' ? '.jpg' : kind === 'video' ? '.mp4' : '.pdf'
    if (kind !== 'document') s.store.addMedia({ id: ids[kind], kind, name: 'test' + ext, size: 16 }, ext)
    writeFileSync(join(dir, 'media', ids[kind] + ext), Buffer.alloc(16))
  }
  function draft(p: Network, f: Format): DirectDraft {
    const m = mediaSpec(p, f)
    const d: DirectDraft = {
      format: f,
      text: f === 'thread' ? 'part 1\n---\npart 2' : f === 'story' ? '' : 'hello',
      assets: [],
    }
    for (let i = 0; i < (f === 'gallery' ? 2 : m.min); i++) {
      const kind = m.accept[0]
      d.assets.push(
        m.source === 'url'
          ? { kind, url: 'https://cdn.example.com/test-' + i }
          : { kind, id: ids[kind] },
      )
    }
    if (p === 'youtube' && ['short', 'video'].includes(f))
      Object.assign(d, { title: 'video', children: false, ai: false, privacy: 'private' })
    if (p === 'tiktok')
      Object.assign(d, { privacy: 'SELF_ONLY', consent: true, brand: 'none', ai: false })
    if (p === 'instagram') d.ai = true
    if (f === 'group') d.group = '789'
    if (p === 'pinterest')
      Object.assign(d, {
        board: '567',
        link: 'https://example.com/landing',
        coverUrl: 'https://cdn.example.com/cover.jpg',
      })
    if (f === 'offer' || f === 'event')
      Object.assign(d, { title: 'Event', start: '2030-02-14T10:00', end: '2030-02-14T12:00' })
    return d
  }
  return { dir, s, call, calls, headers, webCalls, wait, draft, control }
}
test('direct routes: 12 networks and all 43 formats, idempotency, receipts, no Buffer', async (t) => {
  const { call, calls, webCalls, wait, draft } = harness(t)
  assert.deepEqual(
    [...networks].sort(),
    listPlatforms(undefined, undefined, 'global')
      .filter((x) => x.provider === 'buffer')
      .map((x) => x.id)
      .sort(),
  )
  let checked = 0
  for (const p of networks) {
    const conn =
      p === 'substack'
        ? undefined
        : await call('/' + p + '/connect', {
            token,
            ...(p === 'googlebusiness'
              ? { target: 'accounts/1/locations/2' }
              : p === 'bluesky'
                ? { identifier: 'user.bsky.social' }
                : {}),
          })
    const browser =
      p === 'facebook' || p === 'substack' || p === 'youtube'
        ? await call('/' + p + '/browser', {})
        : undefined
    for (const f of formats[p]) {
      const d = draft(p, f)
      const generation = (useBrowser(p, f) ? browser : conn).generation
      const payload = { draft: d, generation }
      const key = randomUUID()
      const before = calls.length
      assert.equal((await call('/' + p + '/check', d)).generation, generation)
      assert.equal(calls.length, before)
      await call('/' + p + '/publish', payload, key, 202)
      let result = await wait(key)
      if (result.state === 'pending') result = await call('/results/' + key + '/sync', {})
      assert.equal(
        result.state,
        f === 'group' || (p === 'youtube' && useBrowser(p, f)) ? 'manual' : 'accepted',
        p + ' ' + f + ' ' + JSON.stringify(result),
      )
      assert.equal(
        result.ids.length,
        f === 'thread' ? 2 : f === 'group' || (p === 'youtube' && useBrowser(p, f)) ? 0 : 1,
      )
      const n = calls.length
      const replay = await call('/' + p + '/publish', payload, key)
      assert.equal(replay.id, key)
      assert.equal(calls.length, n)
      checked++
    }
  }
  assert.equal(checked, 43)
  assert.equal((await call('')).connections.length, 14)
  assert.equal((await call('')).results.length, 43)
  assert.deepEqual(webCalls, [
    'youtube-post',
    'youtube-photo',
    'facebook-group',
    'substack-note',
    'substack-photo',
    'substack-video',
  ])
  assert.ok(!calls.some((c) => c.url.includes('buffer.com')))
  assert.ok(calls.some((c) => c.body?.reply?.in_reply_to_tweet_id))
  assert.ok(calls.some((c) => c.body?.reply_to_id))
  assert.ok(calls.some((c) => c.body?.record?.reply?.root?.cid))
  assert.ok(calls.some((c) => c.body?.in_reply_to_id))
  assert.ok(
    calls.some((c) => c.body?.media_type === 'CAROUSEL' && c.body.children.split(',').length === 2),
  )
  assert.ok(
    calls.some((c) => c.body?.topicType === 'OFFER' && c.body.event.schedule.endTime.hours === 12),
  )
  assert.ok(calls.some((c) => c.body?.content?.media?.id === 'urn:li:document:1'))
  assert.ok(calls.some((c) => c.body?.finalizeUploadRequest?.uploadedPartIds[0] === 'part1'))
  assert.ok(calls.some((c) => c.body?.source_info?.photo_images?.length === 2))
  assert.ok(calls.some((c) => c.body?.link === 'https://example.com/landing' && c.url.endsWith('/pins')))
})
test('direct publishing: stale identity, partial thread, ambiguous transport, account generation and payload guards', async (t) => {
  const { call, wait, control, draft } = harness(t)
  const { generation } = await call('/x/connect', { token })
  const payload = { generation, draft: draft('x', 'thread') }
  const publish = async (data: unknown) => {
    const key = randomUUID()
    await call('/x/publish', { generation, draft: data }, key, 202)
    return wait(key)
  }
  control.failSecond = true
  const partial = await publish(payload.draft)
  assert.equal(partial.state, 'partial')
  assert.equal(partial.ids.length, 1)
  await call('/x/publish', payload, randomUUID(), 409)
  await call('/x/publish', { ...payload, generation: randomUUID() }, randomUUID(), 409)
  await call('/x/publish', { ...payload, draft: draft('x', 'post') }, partial.id, 409)
  control.wrongUser = true
  assert.equal((await publish(draft('x', 'post'))).state, 'failed')
  assert.equal(control.postCount, 2)
  control.wrongUser = false
  control.timeout = true
  assert.equal((await publish(draft('x', 'post'))).state, 'unknown')
  await call('/x/check', { format: 'post', assets: [], text: '界'.repeat(141) }, undefined, 400)
  await call('/instagram/check', { format: 'carousel', assets: [], text: 'hello' }, undefined, 400)
  await call('/tiktok/check', { ...draft('tiktok', 'gallery'), consent: false }, undefined, 400)
  await call(
    '/linkedin/check',
    { format: 'document', assets: [{ id: randomUUID(), kind: 'document' }], text: '' },
    undefined,
    400,
  )
  assert.throws(() =>
    draftSchema.parse({
      format: 'photo',
      text: '',
      assets: [{ kind: 'photo', url: 'https://127.0.0.1/photo' }],
    }),
  )
  assert.throws(() => validateDirect('mastodon', { format: 'thread', assets: [], text: 'just one' }))
})
test('OAuth exchanges bind state, platform and redirect and reject replay', async () => {
  const old = process.env.EASY_GEO_X_CLIENT_ID
  process.env.EASY_GEO_X_CLIENT_ID = 'local-app'
  try {
    const { net } = mock(),
      oauth = new OAuth(net, testPort)
    const { url } = await oauth.start('x')
    const u = new URL(url),
      state = u.searchParams.get('state')!
    assert.equal(u.searchParams.get('code_challenge_method'), 'S256')
    await assert.rejects(oauth.finish('threads', 'code', state))
    await assert.rejects(oauth.finish('x', 'code', state, new URL('https://wrong.test/')))
    const a = await oauth.finish('x', 'code', state)
    assert.equal(a.token, token)
    await assert.rejects(oauth.finish('x', 'code', state))
  } finally {
    if (old === undefined) delete process.env.EASY_GEO_X_CLIENT_ID
    else process.env.EASY_GEO_X_CLIENT_ID = old
  }
})
test('direct restart preserves partial receipts and never resends interrupted jobs', async (t) => {
  const { s, call, calls } = harness(t)
  const cases = [
    ['preparing', 'post', [], 'failed'],
    ['sending', 'thread', ['first-id'], 'partial'],
    ['sending', 'short', ['video-id'], 'unknown'],
    ['sending', 'post', [], 'unknown'],
    ['pending', 'short', ['processed-later'], 'pending'],
  ] as const
  const ids = cases.map(([state, format, receipts]) => {
    const id = randomUUID(),
      network = format === 'short' ? 'youtube' : 'x'
    const r = { id, network, format, label: 'test', state, ids: receipts, message: '', updated: 1 }
    s.store.db
      .prepare('INSERT INTO direct_results VALUES(?,?,?,?,?,?)')
      .run(id, id, network + ':api', '111', JSON.stringify(r), 1)
    return id
  })
  s.start()
  for (const [i, id] of ids.entries()) {
    const result = await call('/results/' + id)
    assert.equal(result.state, cases[i][3])
    assert.deepEqual(result.ids, cases[i][2])
  }
  assert.equal(calls.length, 0)
})
test('TikTok inbox delivery is not reported as published', async (t) => {
  const { call, wait, calls, draft, control } = harness(t)
  const { generation } = await call('/tiktok/connect', { token })
  control.asyncStatus = 'SEND_TO_USER_INBOX'
  for (const f of ['video', 'gallery'] as const) {
    const id = randomUUID()
    await call('/tiktok/publish', { generation, draft: { ...draft('tiktok', f), inbox: true } }, id, 202)
    assert.equal((await wait(id)).state, 'pending')
    const init = calls.find((c) =>
      f === 'video' ? c.url.endsWith('/inbox/video/init/') : c.body?.post_mode === 'MEDIA_UPLOAD',
    )
    assert.ok(init)
    assert.equal(init.body.post_info, undefined)
    assert.equal((await call('/results/' + id + '/sync', {})).state, 'drafted')
  }
})
test('custom developer apps support all ten OAuth providers without exposing app secrets in URLs', async () => {
  const oauth = new OAuth(
    new Http(async (_url, init) => {
      if (init?.method !== 'POST') {
        assert.match(String(_url), /^https:\/\/graph\.(facebook|instagram|threads)\.com\//)
        return Response.json({ access_token: token, expires_in: 5184000 })
      }
      const data = init?.body as URLSearchParams | FormData
      assert.equal(data.get('grant_type'), 'authorization_code')
      assert.equal(data.get('redirect_uri'), 'https://example.org/callback')
      return Response.json({ access_token: token, refresh_token: 'second', expires_in: 3600 })
    }),
    testPort,
  )
  const app = { id: 'demo', secret: 'private-test-secret', redirect: 'https://example.org/callback' }
  const supported = networks.filter((p) => p !== 'bluesky' && p !== 'substack')
  assert.equal(supported.length, 10)
  for (const p of supported) {
    const target =
      p === 'facebook' ? '123' : p === 'googlebusiness' ? 'accounts/1/locations/2' : undefined
    const { url, manual } = await oauth.start(p, target, app)
    assert.ok(manual)
    assert.ok(!url.includes(app.secret))
    const q = new URL(url).searchParams
    assert.equal(q.get(p === 'tiktok' ? 'client_key' : 'client_id'), app.id)
    assert.ok(q.get('scope'))
    await assert.rejects(oauth.finish(p, 'code', q.get('state')!), /地址不匹配/)
    const auth = await oauth.finish(p, 'code', q.get('state')!, new URL(app.redirect))
    assert.equal(auth.token, token)
    assert.equal(auth.target, target)
  }
})
test('login automatically discovers Google destinations, supports page choice and rejects duplicate or cancelled callbacks', async (t) => {
  for (const p of ['FACEBOOK', 'GOOGLEBUSINESS', 'YOUTUBE']) {
    setting(t, 'EASY_GEO_' + p + '_CLIENT_ID', 'test-app')
    setting(t, 'EASY_GEO_' + p + '_CLIENT_SECRET', 'fake-secret')
    setting(t, 'EASY_GEO_' + p + '_TARGET')
    setting(
      t,
      'EASY_GEO_' + p + '_REDIRECT_URI',
      'https://example.org/direct/callback/' + p.toLowerCase(),
    )
  }
  const { call, s, headers, control } = harness(t)
  control.multi = true
  const login = async (p: Network, error = false) => {
    const { url, method } = await call('/' + p + '/login', { format: formats[p][0] })
    assert.equal(method, 'oauth')
    const auth = new URL(url)
    assert.ok(!auth.href.includes('fake-secret'))
    const back = new URL(auth.searchParams.get('redirect_uri')!)
    back.searchParams.set('state', auth.searchParams.get('state')!)
    back.searchParams.set(error ? 'error' : 'code', error ? 'access_denied' : 'fake-code')
    back.searchParams.set('redirect_uri', 'https://evil.invalid/')
    const relay = new URL(loopbackRedirect(back.href)!)
    assert.equal(relay.origin, 'http://127.0.0.1:17321')
    assert.equal(relay.searchParams.has('redirect_uri'), false)
    const callback = () =>
      s.app.inject({ url: relay.pathname + relay.search, headers: { host: headers.host } })
    const r = await callback()
    assert.equal(r.statusCode, error ? 400 : 200, r.body)
    assert.ok(!r.body.includes(token))
    assert.equal((await callback()).statusCode, 400)
  }
  await login('youtube', true)
  assert.equal((await call('')).connections.length, 0)
  await login('youtube')
  await login('googlebusiness')
  await login('facebook')
  const { choices, connections } = await call('')
  assert.deepEqual(connections.map((c: { identity: { id: string } }) => c.identity.id).sort(), [
    'accounts/1/locations/2',
    'channel',
  ])
  assert.equal(choices.facebook.accounts.length, 2)
  const request = choices.facebook.request
  await call('/facebook/choose', { request, index: 2 }, undefined, 409)
  const fb = await call('/facebook/choose', { request, index: 1 })
  assert.equal(fb.identity.id, '456')
  await call('/facebook/choose', { request, index: 1 }, undefined, 409)
  assert.equal((await call('')).choices.facebook, undefined)
  assert.equal(loopbackRedirect('/evil?state=1234567890123456&code=evil'), undefined)
})
test('no app settings: browser login binds the eleven supported sites, never posts API data using a web session', async (t) => {
  for (const p of networks) setting(t, 'EASY_GEO_' + p.toUpperCase() + '_CLIENT_ID')
  const { call, calls, webCalls, wait, draft } = harness(t)
  await call('/youtube/login', { format: 'thread' }, undefined, 400)
  for (const p of networks.filter((n) => n !== 'mastodon')) {
    const format = formats[p][0]
    const { method, connection } = await call('/' + p + '/login', { format })
    assert.equal(method, 'browser')
    await call('/' + p + '/verify', { mode: 'browser' })
    const d = draft(p, format)
    if (p === 'instagram') d.assets = draft('facebook', 'photo').assets
    const { generation } = await call('/' + p + '/check', d)
    assert.equal(generation, connection.generation)
    const id = randomUUID()
    await call('/' + p + '/publish', { generation, draft: d }, id, 202)
    await wait(id)
    assert.equal(webCalls.at(-1), p + '-' + format)
  }
  assert.equal(calls.length, 0)
  assert.equal(webCalls.length, 11)
})
test('Chrome isolates YouTube login, confirms restored channel, fills an upload and ignores public profiles', async (t) => {
  const { dir } = harness(t)
  const channel = 'UC' + 'a'.repeat(22)
  const html =
    '<ytcp-header><button id="create-icon">Create</button></ytcp-header><b id="channel-name">Demo Studio</b><button id="upload-icon">Upload videos</button><ytcp-uploads-dialog><input type="file"><div id="title-textarea"><div contenteditable="true">file name</div></div><div id="description-textarea"><div contenteditable="true"></div></div></ytcp-uploads-dialog>'
  let visits = 0,
    restored = 0
  const driver = new WebLogin(async () => {
    const browser = await launch()
    const open = browser.newContext.bind(browser)
    browser.newContext = async (options) => {
      const ctx = await open(options)
      await ctx.route('**/*', (r) => {
        if (r.request().resourceType() !== 'document') return r.abort()
        if (!r.request().url().startsWith('https://studio.youtube.com/')) return r.abort()
        visits++
        if (options?.storageState && r.request().headers().cookie?.includes('studio=test')) restored++
        return r.fulfill({
          contentType: 'text/html',
          body:
            html +
            '<script>document.cookie="studio=test;path=/";history.replaceState({}, "", "/channel/' +
            channel +
            '")</script>',
        })
      })
      return ctx
    }
    return browser
  })
  t.after(() => driver.close())
  const r = await driver.login('youtube')
  assert.equal(r.account.id, channel)
  assert.equal(r.account.label, 'Demo Studio')
  assert.equal(visits, 2)
  assert.equal(restored, 1)
  const b = await launch()
  t.after(() => b.close())
  const page = await b.newPage()
  await page.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: html }))
  await page.goto(home('youtube') + 'channel/' + channel)
  const path = join(dir, 'test.mp4')
  writeFileSync(path, Buffer.alloc(64))
  await prepareStudio(page, 'youtube', {
    d: { title: 'My short', text: 'sample', assets: [{ kind: 'video' }] },
    files: [{ path }],
  } as Context)
  assert.equal(await page.locator('#title-textarea').innerText(), 'My short')
  assert.equal(await page.locator('#description-textarea').innerText(), 'sample')
  const fixtures = {
    tiktok: '<a data-e2e="nav-profile" href="/@owner">Profile</a>',
    instagram: '<a aria-label="Profile" href="/owner/">Profile</a>',
    threads: '<nav><a href="/@owner" aria-label="Profile">Me</a></nav>',
    linkedin: '<nav><a href="/in/owner" aria-label="Me">Me</a></nav>',
    bluesky: '<a data-testid="profileBtn" href="/profile/owner">Me</a>',
    pinterest: '<a aria-label="Your profile" href="/owner/">Me</a>',
    googlebusiness: '<a aria-label="Google Account: Shop (owner@example.org)">Shop</a>',
  }
  for (const p of Object.keys(fixtures) as Array<keyof typeof fixtures>) {
    await page.goto(home(p))
    await page.setContent('<article><a href="/@visitor">Profile</a></article>')
    assert.equal(await readStudioAccount(p, page), undefined)
    await page.setContent(fixtures[p])
    assert.equal(
      (await readStudioAccount(p, page))?.id,
      p === 'googlebusiness' ? 'owner@example.org' : 'owner',
      p,
    )
  }
})
test('Chrome: one-click official login and OAuth callback, all pickers, upload, batch and simulated editors', async (t) => {
  setting(t, 'EASY_GEO_X_CLIENT_ID', 'test-x-id')
  setting(t, 'EASY_GEO_LINKEDIN_CLIENT_ID', 'test-li-id')
  setting(t, 'EASY_GEO_YOUTUBE_CLIENT_ID')
  const { s, dir } = harness(t)
  const base = await s.app.listen({ host: '127.0.0.1', port: testPort })
  const browser = await launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(8000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const opened: string[] = []
  await page.context().route('https://**/*', (route) => {
    const u = new URL(route.request().url())
    if (!['x.com', 'www.linkedin.com'].includes(u.hostname)) return route.abort()
    opened.push(u.hostname)
    const back = new URL(u.searchParams.get('redirect_uri')!)
    assert.equal(back.origin, base)
    back.searchParams.set('state', u.searchParams.get('state')!)
    back.searchParams.set('code', 'test-auth-code')
    return route.fulfill({ status: 302, headers: { Location: back.href } })
  })
  await page.goto(base)
  await page.getByRole('button', { name: '海外直连', exact: true }).click()
  const panel = page.getByRole('region', { name: '海外直连' })
  const select = panel.getByLabel('直连内容类型')
  await panel.getByRole('button', { name: '登录', exact: true }).click()
  await panel.getByText(/已登录 · youtube/).waitFor()
  assert.equal(await panel.locator('input[type=password]').count(), 0)
  for (const [i, p] of networks.entries()) {
    await panel.locator('.direct-grid button').nth(i).click()
    assert.doesNotMatch(
      await panel.innerText(),
      /Client Key|应用 ID|访问令牌|授权链接|开发者应用|回调地址|应用专用密码/,
    )
    assert.equal(await select.locator('option').count(), formats[p].length)
    for (const f of formats[p]) {
      await select.selectOption(f)
      assert.equal(await select.inputValue(), f)
    }
  }
  await panel.locator('.direct-grid button').nth(networks.indexOf('linkedin')).click()
  await select.selectOption('document')
  await panel.getByLabel('上传直连素材').setInputFiles({
    name: 'sample.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7\nDemo\n%%EOF'),
  })
  await panel.getByText(/sample.pdf/).waitFor()
  await panel.locator('.direct-grid button').nth(networks.indexOf('x')).click()
  await panel.getByRole('button', { name: '登录', exact: true }).click()
  await panel.getByText(/test-x/).waitFor()
  await panel.getByRole('textbox', { name: '正文' }).fill('hello')
  await panel.getByRole('button', { name: '提交当前稿件' }).click()
  await panel.getByRole('button', { name: '确认继续' }).click()
  await panel.getByText('平台已接收').waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await panel.getByText('账号与投稿').click()
  assert.ok(await panel.evaluate((n) => n.scrollWidth <= n.clientWidth + 1))
  await panel.getByRole('textbox', { name: '正文' }).fill('batch-x')
  await panel.getByRole('button', { name: '加入批次' }).click()
  await panel.getByText(/待提交批次 · 1 个账号/).waitFor()
  await panel.locator('.direct-grid button').nth(networks.indexOf('linkedin')).click()
  await select.selectOption('document')
  await panel.getByText(/sample.pdf/).waitFor()
  await panel.getByRole('button', { name: '登录', exact: true }).click()
  await panel.getByRole('button', { name: '检测连接' }).waitFor()
  assert.deepEqual(opened, ['x.com', 'www.linkedin.com'])
  await panel.getByRole('textbox', { name: '正文' }).fill('batch-li')
  await panel.getByRole('button', { name: '加入批次' }).click()
  await panel.getByText(/待提交批次 · 2 个账号/).waitFor()
  await panel.getByRole('button', { name: '确认并批量提交' }).click()
  await panel.getByRole('button', { name: '确认继续' }).click()
  await panel.getByText('平台已接收', { exact: true }).nth(2).waitFor()
  assert.deepEqual(errors, [])
  const editor = await browser.newPage()
  await editor.route('**/*', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: '<nav><button>Create</button><button>Note</button><button>Write something...</button></nav><div role="dialog"><div role="textbox" contenteditable="true"></div><button>Post</button></div>',
    }),
  )
  for (const p of ['facebook', 'substack'] as const) {
    await editor.goto(
      p === 'facebook' ? 'https://www.facebook.com/groups/123/' : 'https://substack.com/home',
    )
    const c = { files: [], d: { text: 'draft', group: '123', assets: [] } } as unknown as Context
    const { submit } = await fillComposer(editor, p, c)
    assert.equal(await submit.innerText(), 'Post')
    assert.equal(await editor.getByRole('textbox').innerText(), 'draft')
    await assert.rejects(fillComposer(editor, p, c), /已有草稿/)
    for (const kind of ['photo', 'video'] as const) {
      const path = join(dir, kind === 'photo' ? 'picture.jpg' : 'movie.mp4')
      writeFileSync(path, Buffer.alloc(24))
      await editor.reload()
      await editor.locator('[role="dialog"]').evaluate((el) => {
        const input = document.createElement('input')
        input.type = 'file'
        input.accept = 'image/*,video/*'
        input.onchange = () => {
          const remove = document.createElement('button')
          remove.ariaLabel = 'Remove attachment'
          remove.innerText = 'Remove'
          el.appendChild(remove)
        }
        el.appendChild(input)
      })
      const media = { ...c, files: [{ path }], d: { ...c.d, assets: [{ kind }] } } as Context
      await fillComposer(editor, p, media)
      assert.equal(
        await editor.locator('input').evaluate((el) => (el as HTMLInputElement).files?.length),
        1,
      )
      assert.equal(await editor.getByRole('textbox').innerText(), 'draft')
    }
  }
})
