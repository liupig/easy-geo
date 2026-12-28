import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, readdirSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { server } from '../src/server.ts'
import { Store } from '../src/store.ts'
import { blank, mediaIds, type Draft } from '../src/shared.ts'
import { instant } from '../src/workspace/calendar.ts'
import { articlePreview, inlineIds, replaceImages } from '../src/workspace/format.ts'
import { canonicalLink } from '../src/workspace/ledger.ts'
import { videoResult } from '../src/platforms/videoChecks.ts'
import type { Driver } from '../src/browser.ts'
import { BufferClient } from '../src/buffer.ts'
import type { Generator } from '../src/ai.ts'

function fixture(
  t: TestContext,
  driver: Partial<Driver> = {},
  generate?: Generator,
  buffer?: BufferClient,
) {
  const dir = mkdtempSync(join(tmpdir(), 'geo-workspace-'))
  const calls: { session: string; body: string }[] = []
  const service = server(
    dir,
    17668,
    {
      login: async () => 'secret-session',
      verify: async (_, session) => session,
      close: async () => {},
      publish: async (_, session, d, _files, commit) => {
        calls.push({ session, body: d.body })
        commit()
        return session
      },
      ...driver,
    },
    generate,
    buffer,
  )
  const headers = {
    host: '127.0.0.1:17668',
    authorization: 'Bearer ' + readFileSync(join(dir, 'api-token'), 'utf8'),
  }
  t.after(async () => {
    await service.app.close()
    rmSync(dir, { recursive: true, force: true })
  })
  service.store.setAccount('weibo', 'connected', '', 'primary')
  async function request(
    url: string,
    payload?: unknown,
    code = 200,
    method: 'GET' | 'PUT' | 'POST' | 'PATCH' | 'DELETE' = payload === undefined ? 'GET' : 'POST',
    extra: Record<string, string> = {},
  ) {
    const r = await service.app.inject({
      method,
      url: '/api/' + url,
      headers: { ...headers, ...extra },
      payload: payload as object | undefined,
    })
    assert.equal(r.statusCode, code, url + ' ' + r.body.slice(0, 450))
    return r.json()
  }
  const submit = (d: Draft, key: string = randomUUID(), status = 202) =>
    request('jobs', d, status, 'POST', { 'idempotency-key': key, 'x-duplicate-check': 'yes' })
  const wait = async () => {
    while (service.queue.tasks.size) await Promise.all([...service.queue.tasks])
  }
  return { ...service, request, submit, wait, calls, dir }
}
const post: Draft = { ...blank('post'), body: '独立工作台版本 3.0', platforms: ['weibo'] }
const utc = (t: number) => new Date(t).toISOString().slice(0, 16)
test('first upgrade backs up and imports drafts once, without assigning current identity to old posts', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'geo-migrate-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const db = new DatabaseSync(join(dir, 'easy-geo.sqlite'))
  db.exec(
    'CREATE TABLE drafts(kind TEXT PRIMARY KEY,content TEXT);CREATE TABLE jobs(id TEXT PRIMARY KEY,created INTEGER,draft TEXT,requestKey TEXT UNIQUE);CREATE TABLE deliveries(job TEXT REFERENCES jobs(id),platform TEXT,generation TEXT,state TEXT,message TEXT,updated INTEGER,PRIMARY KEY(job,platform))',
  )
  db.prepare('INSERT INTO drafts VALUES(?,?)').run('post', JSON.stringify(post))
  db.prepare("INSERT INTO jobs VALUES('old',1,?,'oldKey')").run(JSON.stringify(post))
  db.exec("INSERT INTO deliveries VALUES('old','weibo',NULL,'accepted','',1)")
  db.close()
  for (let i = 0; i < 2; i++) {
    const store = new Store(dir)
    assert.equal(store.db.prepare('SELECT * FROM documents').all().length, 1)
    assert.equal(store.job('old').deliveries[0].label, '历史账号未确认')
    store.db.close()
  }
  assert.equal(readdirSync(dir).filter((s) => s.startsWith('before-workspace')).length, 1)
})
test('lost receipt, idempotency, audit and guarded retry never replay an uncertain submission', async (t) => {
  let attempts = 0
  const { store, request, submit, wait } = fixture(t, {
    async publish(p, s, d, f, commit) {
      attempts++
      commit()
      throw Error('closed')
    },
  })
  const key = randomUUID(),
    j = await submit(post, key)
  await wait()
  const id = j.deliveries[0].id,
    path = 'deliveries/' + id
  assert.equal((await submit(post, key, 200)).id, j.id)
  await submit({ ...post, body: '不同' }, key, 409)
  await submit(post, randomUUID(), 409)
  await request('jobs/' + j.id + '/retry/weibo', {}, 409)
  await request(path + '/reconcile', {})
  const r = await request(path + '/reconcile', {})
  assert.equal(r.state, 'unknown')
  assert.equal(attempts, 1)
  const result = {
    result: 'accepted',
    version: r.version,
    reason: '后台已确认',
    url: 'https://weibo.com/user/42?utm_source=copy',
    visibility: 'public',
  }
  await request(path + '/resolve', { ...result, url: 'https://example.org/fake' }, 400)
  const after = await request(path + '/resolve', result)
  assert.equal(after.url, 'https://weibo.com/user/42')
  assert.equal(after.state, 'accepted')
  assert.ok(after.events.some((v: { detail: string }) => v.detail === '后台已确认'))
  assert.ok(!JSON.stringify(after).includes('secret-session'))
  await request(path + '/resolve', result, 409)
  assert.equal(store.history().length, 1)
})
test('a two-part work ID can only be recorded for Channels, never as a URL or path', async (t) => {
  const { store, request } = fixture(t)
  store.setAccount('channels', 'connected', '', 'video-session')
  for (const platform of ['weibo', 'channels'] as const) {
    const draft = platform === 'channels' ? blank('video') : blank('post')
    const job = store.create(randomUUID(), { ...draft, platforms: [platform] })
    store.mark(job.id, platform, 'unknown')
    const path = 'deliveries/' + job.deliveries[0].id
    const { version } = await request(path)
    const row = { version, result: 'accepted', reason: '后台核实匹配', workId: 'opaque/ab-c_123' }
    await request(path + '/resolve', { ...row, workId: 'https://example.com/path' }, 400)
    await request(path + '/resolve', { ...row, workId: '../path' }, 400)
    if (platform === 'weibo') await request(path + '/resolve', row, 400)
    else {
      const result = await request(path + '/resolve', row)
      assert.equal(result.workId, row.workId)
      assert.equal(result.state, 'accepted')
      assert.ok(!result.url)
    }
  }
})
test('long receipt IDs, unsafe links and real markdown image positions', () => {
  const x = videoResult('douyin', '/web/api/media/aweme/create/', {
    status_code: 0,
    item_id: '7212123456789012345',
  })
  assert.equal(x?.link?.url, 'https://www.douyin.com/video/7212123456789012345')
  assert.equal(
    videoResult('douyin', '/web/api/media/aweme/create/', {
      status_code: 0,
      item_id: Number.MAX_SAFE_INTEGER + 1,
    }),
    undefined,
  )
  assert.throws(() => canonicalLink('https://example.org/a?access_token=secret'))
  assert.notEqual(
    canonicalLink('https://youtube.com/watch?v=1'),
    canonicalLink('https://youtube.com/watch?v=2'),
  )
  const a = randomUUID(),
    b = randomUUID(),
    m = '![a](media:' + a + ')',
    fake = '![code](media:' + randomUUID() + ')'
  const body = [
    '# A',
    m + ' ' + m,
    '`' + fake + '`',
    '```mermaid',
    fake,
    '```',
    '![b](media:' + b + ')',
    '<script>alert(1)</script>',
  ].join('\n\n')
  const out = articlePreview(body, 'wechat')
  assert.equal(out.images.length, 3)
  assert.deepEqual(inlineIds(body), [a, b])
  assert.ok(!out.html.includes('<script>'))
  assert.ok(out.warnings.length)
  const result = replaceImages(
    body,
    new Map([
      ['media:' + a, 'https://i.example.org/1'],
      ['media:' + b, 'https://i.example.org/2'],
    ]),
  )
  assert.equal(result.split(fake).length, 3)
  assert.equal(articlePreview(result).images.length, 3)
  assert.deepEqual(mediaIds({ ...blank('article'), body }), [a, b])
})
test('immutable drafts, concurrent edits, locked facts and works linked to the frozen revision', async (t) => {
  const { request } = fixture(t, {}, async (_s, _i, schema) =>
    Object.fromEntries(
      Object.keys((schema as any).properties).map((k) => [k, k === 'tags' ? ['标签'] : '修改为 9.0']),
    ),
  )
  const rev = await request('documents', { content: post, locks: ['3.0'] })
  const path = 'documents/' + rev.doc + '/revisions'
  await request('revisions/' + rev.id + '/suggest', { platform: 'weibo' }, 422)
  const v = await request(path, { baseRevisionId: rev.id, content: { ...post, body: '另一个版本' } })
  await request(path, { baseRevisionId: rev.id, content: post }, 409)
  assert.equal((await request('revisions/' + rev.id)).content.body, post.body)
  const headers = { 'idempotency-key': randomUUID(), 'x-revision-id': v.id }
  await request('jobs', post, 409, 'POST', headers)
  await request('jobs', v.content, 202, 'POST', headers)
  assert.equal((await request('documents/' + rev.doc + '/works'))[0].revision, v.id)
})
test('media crop creates a new image and referenced originals cannot be removed', async (t) => {
  const { store, request, dir } = fixture(t)
  const id = randomUUID(),
    file = join(dir, 'media', id + '.png')
  copyFileSync('web/icons/zhihu.png', file)
  store.addMedia({ id, name: 'test.png', kind: 'photo', size: readFileSync(file).length }, '.png')
  const asset = await request('assets/' + id + '/derive', { width: 160, height: 110 })
  assert.notEqual(asset.id, id)
  await request('documents', { content: { ...blank('article'), body: '![图](media:' + id + ')' } })
  await request('assets/' + id, undefined, 409, 'DELETE')
  await request('assets/' + asset.id, undefined, 200, 'DELETE')
  assert.equal(store.media([id, asset.id]).length, 1)
})
test('two accounts, one batch, independent drafts, duplicate scans and expired schedule', async (t) => {
  const { request, store, workers, calls, wait } = fixture(t)
  const acc = await request('accounts', { platform: 'weibo', label: '品牌号' })
  assert.ok(!JSON.stringify(acc).includes('secret-session'))
  const extra = acc.profiles.find((a: { primary: boolean }) => !a.primary).id
  await request('account-groups', { name: '全部账号', members: [extra, 'weibo'] })
  const due = Date.now() + 3600000,
    target = { platform: 'weibo', executor: 'local', zone: 'UTC', localTime: utc(due) }
  const body = {
    content: post,
    targets: [
      { ...target, profile: 'weibo' },
      { ...target, profile: extra, content: { ...post, body: '第二稿' } },
    ],
  }
  const preview = await request('dispatches/preview', body)
  const headers = { 'idempotency-key': randomUUID() },
    input = { ...body, confirmation: preview.confirmation }
  const confirmed = await request('dispatches', input, 200, 'POST', headers)
  assert.equal((await request('dispatches', input, 200, 'POST', headers)).id, confirmed.id)
  assert.equal(calls.length, 0)
  workers.calendar.tick(due)
  workers.calendar.tick(due)
  await wait()
  assert.equal(store.history().length, 2)
  assert.deepEqual(calls.map((x) => x.body).sort(), [post.body, '第二稿'].sort())
  assert.equal(calls.find((x) => x.body === '第二稿')?.session, 'secret-session')
  const other = { content: { ...post, body: '计划过期' }, targets: [{ ...target, profile: 'weibo' }] }
  const check = await request('dispatches/preview', other)
  await request('dispatches', { ...other, confirmation: check.confirmation }, 200, 'POST', {
    'idempotency-key': randomUUID(),
  })
  workers.calendar.tick(due + 1800000)
  const late = (await request('schedules')).find((s: { state: string }) => s.state === 'paused')
  assert.ok(late)
  assert.equal(calls.length, 2)
  await request('schedules/' + late.id + '/cancel', { version: late.version })
  await request('schedules/' + late.id + '/cancel', { version: late.version }, 409)
  await request('accounts/' + extra, undefined, 200, 'DELETE')
  assert.equal((await request('accounts')).profiles.length, 1)
})
test('frozen login generation and DST reject stale or ambiguous execution', async (t) => {
  assert.throws(() => instant('2026-11-01T01:30', 'America/New_York'))
  assert.throws(() => instant('2026-03-08T02:30', 'America/New_York'))
  assert.equal(instant('2027-01-01T18:00', 'Asia/Shanghai'), Date.parse('2027-01-01T10:00Z'))
  const { request, store, calls, workers } = fixture(t)
  const due = Date.now() + 3600000
  const body = {
    content: post,
    targets: [
      { platform: 'weibo', profile: 'weibo', zone: 'UTC', executor: 'local', localTime: utc(due) },
    ],
  }
  const prev = await request('dispatches/preview', body)
  await request('dispatches', { ...body, confirmation: prev.confirmation }, 200, 'POST', {
    'idempotency-key': randomUUID(),
  })
  store.setAccount('weibo', 'connected', '', 'different')
  workers.calendar.tick(due)
  assert.equal((await request('schedules'))[0].state, 'paused')
  assert.equal(calls.length, 0)
})
test('Buffer reservation, concurrency, network ambiguity and late link use the original post', async (t) => {
  let sent = false,
    hasLink = false,
    creates = 0,
    unconfirmed = false
  let dueAt = ''
  const postId = 'external-1'
  const buffer = new BufferClient(
    async (_url, init) => {
      const {
        query,
        variables: { input },
      } = JSON.parse(String(init?.body))
      const ok = (data: object) => Response.json({ data })
      const channel = {
        id: 'ch-x',
        service: 'twitter',
        organizationId: 'org',
        displayName: 'Team',
        name: 'ch-x',
        type: 'business',
        isDisconnected: false,
        isLocked: false,
      }
      const remote = () => ({
        id: postId,
        channelId: channel.id,
        status: sent ? 'sent' : 'scheduled',
        dueAt,
        externalLink: hasLink ? 'https://x.com/test/status/123?utm_source=test' : null,
        sentAt: sent ? new Date(Date.now() - 2 * 86400000).toISOString() : null,
        allowedActions: ['deletePost', 'updatePostSchedule'],
      })
      if (query.startsWith('query Channel(')) return ok({ channel })
      if (query.startsWith('mutation Create')) {
        assert.equal(input.mode, 'customScheduled')
        creates++
        dueAt = input.dueAt
        return ok({ createPost: { __typename: 'PostActionSuccess', post: remote() } })
      }
      assert.equal(input.id, postId)
      if (query.startsWith('query Post(')) return ok({ post: remote() })
      if (query.startsWith('mutation Move')) {
        dueAt = input.dueAt
        if (unconfirmed) throw Error('closed')
        return ok({ editPost: { __typename: 'PostActionSuccess', post: remote() } })
      }
      throw Error('unexpected request')
    },
    async (value) => value,
  )
  const { request, store, wait } = fixture(t, {}, undefined, buffer)
  store.setAccount(
    'x',
    'connected',
    'Team',
    JSON.stringify({ token: 'token', channelId: 'ch-x', organizationId: 'org' }),
  )
  const future = Date.now() + 3600000,
    zone = 'UTC',
    body = {
      content: { ...post, platforms: ['x'] },
      targets: [{ platform: 'x', profile: 'x', executor: 'buffer', zone, localTime: utc(future) }],
    }
  const review = await request('dispatches/preview', body)
  await request('dispatches', { ...body, confirmation: review.confirmation }, 200, 'POST', {
    'idempotency-key': randomUUID(),
  })
  await wait()
  const [s] = await request('schedules')
  assert.equal(s.state, 'reserved')
  assert.equal(creates, 1)
  const path = 'schedules/' + s.id,
    id = store.job(s.job).deliveries[0].id!
  const move = { zone, localTime: utc(future + 600000), version: s.version }
  const [changed] = await request(path, move, 200, 'PATCH')
  assert.equal(changed.remoteDue, Date.parse(dueAt))
  await request(path, move, 409, 'PATCH')
  unconfirmed = true
  await request(
    path,
    { ...move, version: changed.version, localTime: utc(future + 1200000) },
    422,
    'PATCH',
  )
  assert.equal((await request('schedules'))[0].state, 'uncertain')
  const reconcile = 'deliveries/' + id + '/reconcile'
  await request(reconcile, {})
  assert.equal((await request('schedules'))[0].state, 'mismatch')
  sent = true
  assert.equal((await request(reconcile, {})).state, 'accepted')
  hasLink = true
  assert.equal((await request(reconcile, {})).url, 'https://x.com/test/status/123')
  assert.equal(creates, 1)
})
test('distinct cover assets reach only their requested platforms; private address import is rejected', async (t) => {
  const { request } = fixture(t)
  const media = randomUUID(),
    one = randomUUID(),
    two = randomUUID()
  const check = await request('check', {
    kind: 'video',
    platforms: ['baijiahao', 'douyin', 'channels'],
    media: [media],
    cover: one,
    variants: { douyin: { cover: two } },
  })
  assert.deepEqual(mediaIds(check.previews.baijiahao), [media, one])
  assert.deepEqual(mediaIds(check.previews.douyin), [media, two])
  assert.deepEqual(mediaIds(check.previews.channels), [media])
  await request('assets/import', { url: 'https://127.0.0.1/secret', confirmDownload: true }, 400)
  const { publicAddress } = await import('../src/workspace/remote-image.ts')
  for (const ip of ['192.168.1.2', '127.0.0.1', '10.1.1.1', '169.254.169.254', '::1', '100.64.1.2'])
    assert.equal(publicAddress(ip), false)
  const remote = 'https://images.example.org/cat.png'
  const value = replaceImages(
    '![a](' + remote + ')\n\n`![b](' + remote + ')`',
    new Map([[remote, 'media:' + one]]),
    true,
  )
  assert.deepEqual(inlineIds(value), [one])
  assert.ok(value.includes('`![b](' + remote + ')`'))
})

test('optional per-target cover survives calendar projection and unimported remote pictures are blocked', async (t) => {
  const { store, request, dir, wait } = fixture(t)
  store.setAccount('douyin', 'connected', '', 'user1')
  const media = randomUUID(),
    cover = randomUUID()
  for (const [id, kind] of [
    [media, 'video'],
    [cover, 'photo'],
  ] as const) {
    store.addMedia({ id, kind, size: 123, name: 'fixture' }, '.png')
    copyFileSync('web/icons/zhihu.png', join(dir, 'media', id + '.png'))
  }
  const body = {
    content: {
      kind: 'video',
      title: '完整封面',
      media: [media],
      platforms: ['douyin'],
      variants: { douyin: { cover } },
    },
    targets: [{ profile: 'douyin', platform: 'douyin', executor: 'now', zone: 'Asia/Shanghai' }],
  }
  const preview = await request('dispatches/preview', body)
  assert.equal(preview.items[0].payload.cover, cover)
  const result = await request(
    'dispatches',
    { ...body, confirmation: preview.confirmation },
    200,
    'POST',
    { 'idempotency-key': randomUUID() },
  )
  await wait()
  assert.equal(store.ledger.forJob(result.items[0].job, 'douyin').payload.cover, cover)
  const unsupported = await request('check', {
    kind: 'article',
    body: '![说明](https://images.example.org/a.png)',
    title: '说明',
    platforms: ['zhihu'],
  })
  assert.match(unsupported.errors.join(','), /外部图片转存/)
  const plain = articlePreview('# 标题\n\n1. 第一步\n2. 第二步\n\n```mermaid\nA-->B\n```', 'zhihu')
  assert.match(plain.text, /1\. 第一步\n2\. 第二步/)
  assert.match(plain.warnings.join(' '), /流程图/)
})

test('disconnecting a primary account detaches group membership and pauses its plans immediately', async (t) => {
  const { request, store, workers, calls } = fixture(t)
  const due = Date.now() + 3600000
  await request('account-groups', { name: '运营组', members: ['weibo'] })
  const body = {
    content: post,
    targets: [
      { platform: 'weibo', profile: 'weibo', zone: 'UTC', executor: 'local', localTime: utc(due) },
    ],
  }
  const review = await request('dispatches/preview', body)
  await request('dispatches', { ...body, confirmation: review.confirmation }, 200, 'POST', {
    'idempotency-key': randomUUID(),
  })
  await request('platforms/weibo', undefined, 200, 'DELETE')
  store.setAccount('weibo', 'connected', '其他用户', 'new-session')
  assert.deepEqual((await request('accounts')).groups[0].members, [])
  assert.equal((await request('schedules'))[0].state, 'paused')
  workers.calendar.tick(due)
  assert.equal(calls.length, 0)
})
test('CLI lists connected profiles, drafts and schedules without publishing', async (t) => {
  const { app, dir, store } = fixture(t)
  const { mkdirSync } = await import('node:fs')
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const home = join(dir, 'home')
  mkdirSync(join(home, '.easy-geo'), { recursive: true })
  copyFileSync(join(dir, 'api-token'), join(home, '.easy-geo', 'api-token'))
  await app.listen({ host: '127.0.0.1', port: 17668 })
  const script = `const send=globalThis.fetch;globalThis.fetch=(address,opts)=>{const url=new URL(address);if(url.origin!=='http://127.0.0.1:17321')throw Error('unexpected host');url.port='17668';return send(url,opts)};await import('./skills/easy-geo/scripts/geo.mjs')`
  const cli = async (...args: string[]) => {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ['--input-type=module', '-e', script, 'geo.mjs', ...args],
      { env: { ...process.env, HOME: home, USERPROFILE: home }, windowsHide: true, timeout: 15000 },
    )
    return JSON.parse(stdout)
  }
  assert.equal((await cli('profiles')).profiles[0].id, 'weibo')
  assert.deepEqual(await cli('documents'), [])
  assert.deepEqual(await cli('schedules'), [])
  assert.equal(store.history().length, 0)
})

test('REST rejects duplicate posts without opt-in and never overrides an unresolved delivery', async (t) => {
  const { request, wait, calls, store } = fixture(t)
  const send = (code: number, extra: Record<string, string> = {}) =>
    request('jobs', post, code, 'POST', { 'idempotency-key': randomUUID(), ...extra })
  const key = randomUUID()
  const first = await send(202, { 'idempotency-key': key })
  await wait()
  assert.equal((await send(200, { 'idempotency-key': key })).id, first.id)
  await send(409)
  await send(409, { 'x-duplicate-check': 'no' })
  assert.equal(calls.length, 1)
  const second = await send(202, { 'x-confirm-repeat': 'yes' })
  await wait()
  assert.notEqual(first.id, second.id)
  assert.equal(calls.length, 2)
  store.mark(first.id, 'weibo', 'unknown', '原回执存在疑问')
  await send(409, { 'x-confirm-repeat': 'yes' })
  assert.equal(calls.length, 2)
})
test('calendar returns new and replayed batches even after two thousand older schedules', async (t) => {
  const { store, request, calls } = fixture(t)
  const batch = randomUUID(),
    now = Date.now(),
    generation = store.account('weibo').generation
  store.db.prepare('INSERT INTO batches VALUES(?,?,?,?)').run(batch, 'history-seed', 'test', now)
  const insert = store.db.prepare(
    "INSERT INTO schedules(id,batch,profile,platform,label,generation,draft,executor,zone,due,state,created,signature) VALUES(?,?,'weibo','weibo','模拟账号',?,?,'local','UTC',?,'canceled',?,'history')",
  )
  store.db.exec('BEGIN')
  for (let i = 0; i < 2000; i++)
    insert.run(randomUUID(), batch, generation, JSON.stringify(post), now - i, now)
  store.db.exec('COMMIT')
  const body = {
    content: post,
    targets: [
      {
        platform: 'weibo',
        profile: 'weibo',
        zone: 'UTC',
        executor: 'local',
        localTime: utc(now + 3600000),
      },
    ],
  }
  const { confirmation } = await request('dispatches/preview', body)
  const headers = { 'idempotency-key': randomUUID() }
  const first = await request('dispatches', { ...body, confirmation }, 200, 'POST', headers)
  const replay = await request('dispatches', { ...body, confirmation }, 200, 'POST', headers)
  assert.equal(first.items.length, 1)
  assert.equal(first.items[0].batch, first.id)
  assert.equal(first.items[0].state, 'planned')
  assert.deepEqual(replay, first)
  assert.equal((await request('schedules')).length, 2001)
  assert.deepEqual(await request('schedules?offset=2000&limit=1'), first.items)
  assert.deepEqual(await request('schedules?from=' + (now + 1)), first.items)
  assert.equal(calls.length, 0)
})

test('draft recovery is separate, protects referenced media and rejects stale deletion', async (t) => {
  const { request, store } = fixture(t)
  const id = randomUUID(),
    path = 'recoveries/' + id,
    media = randomUUID()
  store.addMedia({ id: media, kind: 'photo', name: '原图.png', size: 100 }, '.png')
  await request(
    'assets/' + media,
    { name: '配图', folder: '品牌', tags: '上新', favorite: true },
    200,
    'PATCH',
  )
  assert.equal((await request('assets'))[0].folder, '品牌')
  await request('drafts', post, 200, 'PUT')
  const content = { ...blank('article'), body: '![图](media:' + media + ')' }
  const saved = await request(path, { content }, 200, 'PUT')
  assert.equal((await request(path)).media[0].name, '配图')
  assert.equal((await request('drafts')).drafts[0].body, post.body)
  assert.deepEqual(await request('assets/' + media + '/references'), ['自动保存'])
  await request('assets/' + media, undefined, 409, 'DELETE')
  await request(path + '?updated=1', undefined, 409, 'DELETE')
  await request(path + '?updated=' + saved.updated, undefined, 200, 'DELETE')
  await request('assets/' + media, undefined, 200, 'DELETE')
  assert.equal((await request('recoveries')).length, 0)
})
test('per-platform rewrite highlights new numbers and URLs without overwriting the original', async (t) => {
  let prompt = ''
  const { request } = fixture(t, {}, async (_system, input) => {
    prompt = input
    return { body: '更新到 4.0，详情见 https://example.com/new', tags: ['工具'] }
  })
  const rev = await request('documents', { content: post })
  const idea = await request('revisions/' + rev.id + '/suggest', {
    platform: 'weibo',
    instruction: '说明更新内容',
  })
  assert.match(prompt, /说明更新内容/)
  assert.deepEqual(idea.checks, ['请核对新增数字 4.0', '请核对新链接 https://example.com/new'])
  assert.equal((await request('revisions/' + rev.id)).content.body, post.body)
})
test('weekly recurring dispatch, DST rejection, schedule conflicts and atomic bulk validation', async (t) => {
  const { request, calls } = fixture(t)
  const target = {
    platform: 'weibo',
    profile: 'weibo',
    executor: 'local',
    zone: 'America/New_York',
    localTime: '2031-03-02T02:30',
  }
  const body = { content: post, targets: [target], recurrence: { frequency: 'weekly', count: 3 } }
  await request('dispatches/preview', body, 400)
  target.localTime = '2031-03-02T09:15'
  const review = await request('dispatches/preview', body)
  assert.equal(review.items.length, 3)
  assert.equal(review.items[1].due - review.items[0].due, 167 * 3600000)
  const result = await request(
    'dispatches',
    { ...body, confirmation: review.confirmation },
    200,
    'POST',
    { 'idempotency-key': randomUUID() },
  )
  assert.equal(result.items.length, 3)
  const other = { ...body, content: { ...post, body: '不同稿件' } }
  const collision = await request('dispatches/preview', other)
  assert.equal(collision.items[0].conflicts.length, 1)
  await request('dispatches', { ...other, confirmation: collision.confirmation }, 409, 'POST', {
    'idempotency-key': randomUUID(),
  })
  const items = result.items.map(({ id, version }: { id: string; version: number }) => ({ id, version }))
  const edit = { items, action: 'move', days: 1 }
  const move = await request('schedules/bulk', edit)
  await request('schedules/bulk', { ...edit, confirmation: move.confirmation, days: 2 }, 409)
  assert.equal((await request('schedules'))[0].due, result.items[0].due)
  await request('schedules/bulk', { ...edit, confirmation: move.confirmation })
  await request('schedules/bulk', { ...edit, confirmation: move.confirmation }, 409)
  const updated = await request('schedules')
  assert.equal(updated[0].due, result.items[0].due + 86400000)
  const cancel = {
    action: 'cancel',
    items: updated.map(({ id, version }: { id: string; version: number }) => ({ id, version })),
  }
  const preview = await request('schedules/bulk', cancel)
  await request('schedules/bulk', { ...cancel, confirmation: preview.confirmation })
  assert.ok((await request('schedules')).every((s: { state: string }) => s.state === 'canceled'))
  assert.equal(calls.length, 0)
})
test('health view separates manual label and observed identity and expires on identity change', async (t) => {
  let name = 'alice'
  const { request, store } = fixture(t, {
    verify: async (_, s, identity) => {
      identity?.(name)
      return s
    },
  })
  await request('account-health/label', { platform: 'weibo', profile: 'weibo', note: '产品号' })
  await request('platforms/weibo/verify', {})
  const health = await request('account-health')
  assert.equal(health[0].observed, 'alice')
  assert.equal(health[0].note, '产品号')
  assert.ok(!JSON.stringify(health).includes('session'))
  name = 'other'
  await request('platforms/weibo/verify', {})
  assert.equal(store.account('weibo').state, 'expired')
  assert.ok((await request('account-health'))[0].alerts.includes('登录已过期'))
})
test('article verification binds a canonical work id and never republishes', async (t) => {
  const { articleLink, checkLink } = await import('../src/workspace/work-link.ts')
  const url = 'https://juejin.cn/post/123456789'
  assert.equal(articleLink('juejin', url + '?utm_source=copy')?.workId, '123456789')
  assert.equal(articleLink('juejin', 'https://juejin.cn.example.org/post/123456789'), undefined)
  assert.equal(checkLink('juejin', '777', url), undefined)
  let calls = 0
  const { store, request } = fixture(t, {
    inspect: async (_p, id, d) => {
      calls++
      assert.equal(d?.title, '文章示例')
      return { workId: id, url }
    },
  })
  store.setAccount('juejin', 'connected', '', 'test-session')
  const d: Draft = {
    ...blank('article'),
    platforms: ['juejin'],
    title: '文章示例',
    body: '正文内容足够长，可用于核实。',
  }
  const j = store.create(randomUUID(), d),
    id = j.deliveries[0].id!
  store.mark(j.id, 'juejin', 'unknown', '回执中断')
  store.ledger.proof(id, { workId: '123456789' }, 'platform')
  const audit = await request('delivery-audit')
  assert.deepEqual(audit.ids, [id])
  const result = await request('delivery-audit/check', { ids: [id, id] })
  assert.equal(result[0].visible, true)
  assert.equal(store.ledger.get(id).state, 'accepted')
  assert.equal(calls, 1)
  assert.deepEqual((await request('delivery-audit')).ids, [])
})
test('version diff preserves removed lines', async () => {
  const { lineDiff } = await import('../web/workspace/Diff.tsx')
  assert.deepEqual(lineDiff('a\nb\nc', 'a\n新\nc'), [
    { op: '-', text: 'b' },
    { op: '+', text: '新' },
  ])
})
