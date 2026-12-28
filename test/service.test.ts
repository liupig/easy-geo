import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { server } from '../src/server.ts'
import { active, blank, type Job, type Platform } from '../src/shared.ts'
import type { Driver } from '../src/browser.ts'
import { Expired, StepError } from '../src/platforms/tools.ts'
import { seal } from '../src/session.ts'

function harness(
  t: TestContext,
  publish: Driver['publish'] = async (p, s, d, f, send) => {
    send()
    return s
  },
) {
  const dir = mkdtempSync(join(tmpdir(), 'easy-geo-test-'))
  const { app, store, start, queue } = server(dir, 17322, {
    verify: async (id, s) => s,
    login: async () => 'sensitive-auth-blob',
    publish,
    close: async () => {},
  })
  start()
  t.after(async () => {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const headers = {
    host: '127.0.0.1:17322',
    authorization: 'Bearer ' + readFileSync(join(dir, 'api-token'), 'utf8'),
  }
  const request = (
    url: string,
    method: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET',
    payload?: object,
    key?: string,
  ) =>
    app.inject({
      url: '/api/' + url,
      method,
      headers: { ...headers, ...(key ? { 'idempotency-key': key } : {}) },
      payload,
    })
  const connect = (...ids: Platform[]) =>
    ids.forEach((id) => store.setAccount(id, 'connected', '', 'test-session'))
  const settle = async () => {
    while (queue.tasks.size) await Promise.all(queue.tasks)
  }
  return { app, store, queue, request, headers, connect, settle }
}
const post = { kind: 'post', body: '测试一条动态', platforms: ['weibo', 'bilibili'] }
test('protect local API, keep session out of responses and forget on disconnect', async (t) => {
  const { app, store, headers, request, settle } = harness(t)
  const url = '/api/platforms'
  assert.equal((await app.inject({ url, headers: { host: headers.host } })).statusCode, 401)
  assert.equal(
    (await app.inject({ url, headers: { ...headers, origin: 'https://other.invalid' } })).statusCode,
    403,
  )
  assert.equal(
    (await app.inject({ url, headers: { ...headers, host: 'other.invalid' } })).statusCode,
    403,
  )
  assert.equal((await request('platforms/weibo/login', 'POST')).statusCode, 202)
  await settle()
  const response = await request('platforms')
  assert.doesNotMatch(response.body, /sensitive-auth-blob|generation|session/)
  assert.equal(store.account('weibo').state, 'connected')
  const checked = await request('platforms/weibo/verify', 'POST')
  assert.equal(checked.json().state, 'connected')
  assert.doesNotMatch(checked.body, /sensitive-auth-blob|generation|session/)
  await request('platforms/weibo', 'DELETE')
  assert.equal(store.account('weibo').session, null)
})
test('draft persistence, preflight and strict input validation never enqueue', async (t) => {
  const { store, request, connect } = harness(t)
  assert.equal((await request('drafts', 'PUT', post)).statusCode, 200)
  assert.equal((await request('drafts')).json().drafts[0].body, post.body)
  assert.equal((await request('check', 'POST', post)).json().ok, false)
  connect('weibo', 'bilibili')
  assert.equal((await request('check', 'POST', post)).json().ok, true)
  for (const bad of [
    { platforms: ['weibo', 'weibo'] },
    { platforms: ['unknown'] },
    { media: ['../file'] },
    { file: 'C:/foo' },
    { platforms: ['douyin'] },
    { kind: 'video' },
  ]) {
    assert.equal((await request('jobs', 'POST', { ...post, ...bad }, randomUUID())).statusCode, 400)
  }
  assert.equal((await request('jobs', 'POST', post)).statusCode, 400)
  assert.equal(store.history().length, 0)
})
test('stream media to generated names, reject unsupported media, reference uploaded bytes', async (t) => {
  const { app, headers, store, connect, request } = harness(t)
  const send = (data: Buffer) =>
    app.inject({
      url: '/api/media',
      method: 'POST',
      headers: { ...headers, 'content-type': 'multipart/form-data; boundary=test-boundary' },
      payload: Buffer.concat([
        Buffer.from(
          '--test-boundary\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n',
        ),
        data,
        Buffer.from('\r\n--test-boundary--\r\n'),
      ]),
    })
  assert.equal((await send(Buffer.from('invalid'))).statusCode, 400)
  const bytes = readFileSync('web/icons/zhihu.png')
  const response = await send(bytes)
  assert.equal(response.statusCode, 201, response.body)
  const { id } = response.json()
  assert.deepEqual(readFileSync(store.file(id)), bytes)
  connect('weibo')
  assert.equal(
    (
      await request('check', 'POST', {
        kind: 'photo',
        platforms: ['weibo'],
        title: '图文',
        body: '介绍',
        media: [id],
      })
    ).json().ok,
    true,
  )
})
test('idempotent fan-out, independent failures, avoid duplicate submissions after ambiguous receipt', async (t) => {
  const calls: string[] = []
  const { request, connect, settle, store } = harness(t, async (id, s, d, f, send) => {
    calls.push(id)
    if (id === 'bilibili' && calls.filter((x) => x === id).length === 1)
      throw new StepError('missing field')
    send()
    if (id === 'weibo') throw new Error('network')
    return s
  })
  connect('weibo', 'bilibili')
  const key = randomUUID()
  const r = await request('jobs', 'POST', post, key)
  assert.equal(r.statusCode, 202, r.body)
  const job: Job = r.json()
  await settle()
  assert.equal((await request('jobs', 'POST', post, key)).json().id, job.id)
  assert.equal((await request('jobs', 'POST', { ...post, body: 'different' }, key)).statusCode, 409)
  assert.deepEqual(
    store.job(job.id).deliveries.map((x) => x.state),
    ['unknown', 'failed'],
  )
  assert.equal((await request('jobs/' + job.id + '/retry/weibo', 'POST')).statusCode, 409)
  assert.equal((await request('jobs/' + job.id + '/retry/bilibili', 'POST')).statusCode, 200)
  await settle()
  assert.deepEqual(calls, ['weibo', 'bilibili', 'bilibili'])
  assert.deepEqual(
    store.job(job.id).deliveries.map((x) => x.state),
    ['unknown', 'accepted'],
  )
})
test('serialize same-account jobs, allow independent work, expiry stops next job, cancel queued targets', async (t) => {
  const called: Platform[] = []
  // The account must expire after all three jobs enter the queue, even on a busy machine.
  let expire!: () => void
  const queued = new Promise<void>((resolve) => { expire = resolve })
  const { request, connect, settle, store } = harness(t, async (id, s, d, f, send) => {
    called.push(id)
    if (id === 'weibo') {
      await queued
      throw new Expired('expired')
    }
    send()
    return s
  })
  connect('weibo', 'bilibili')
  const ids: string[] = []
  try {
    for (let i = 0; i < 3; i++) {
      const res = await request('jobs', 'POST', { ...post, body: post.body + ' ' + i }, randomUUID())
      assert.equal(res.statusCode, 202)
      ids.push(res.json().id)
    }
    await request('jobs/' + ids[2] + '/cancel', 'POST')
  } finally {
    expire()
  }
  await settle()
  assert.equal(called.filter((p) => p === 'weibo').length, 1)
  assert.equal(store.job(ids[0]).deliveries[1].state, 'accepted')
  assert.equal(store.job(ids[1]).deliveries[0].state, 'expired')
  assert.equal(store.job(ids[2]).deliveries[0].state, 'canceled')
  assert.equal(store.account('weibo').session, null)
})
test('recover interrupted jobs without replaying a click', async (t) => {
  const { store, connect } = harness(t)
  connect('bilibili', 'weibo')
  const job = store.create(randomUUID(), {
    ...blank('post'),
    body: 'test',
    platforms: ['bilibili', 'weibo'],
  })
  store.mark(job.id, 'bilibili', 'preparing')
  store.mark(job.id, 'weibo', 'submitting')
  store.recover()
  assert.deepEqual(
    store.job(job.id).deliveries.map((x) => x.state),
    ['failed', 'unknown'],
  )
  assert.equal(store.pending().length, 0)
})
test('Douyin verification keeps the job active and cannot be retried after a missing receipt', async (t) => {
  let calls = 0
  const { store, queue, request, connect, settle } = harness(
    t,
    async (_, _s, _d, _files, commit, notice) => {
      calls++
      commit()
      notice!('请用抖音 App 扫码验证', 'verifying')
      const pending = store.history()[0].deliveries[0]
      assert.equal(pending.state, 'verifying')
      assert.ok(active(pending))
      assert.equal(
        (await request('jobs/' + store.history()[0].id + '/retry/douyin', 'POST')).statusCode,
        409,
      )
      throw new StepError('等待本人扫码验证超时')
    },
  )
  connect('douyin')
  const job = store.create(randomUUID(), { ...blank('video'), platforms: ['douyin'] })
  queue.pump()
  await settle()
  const result = store.job(job.id).deliveries[0]
  assert.equal(result.state, 'unknown')
  assert.match(result.message, /扫码验证超时/)
  assert.equal((await request('jobs/' + job.id + '/retry/douyin', 'POST')).statusCode, 409)
  assert.equal(store.account('douyin').state, 'connected')
  assert.equal(calls, 1)
})
test('Douyin retains the verification context if the browser disconnects after the prompt', async (t) => {
  const { store, queue, connect, settle } = harness(t, async (_, _s, _d, _files, commit, notice) => {
    commit()
    notice!('扫码', 'verifying')
    notice!('等候回执', 'submitting')
    throw new Error('private browser error')
  })
  connect('douyin')
  const job = store.create(randomUUID(), { ...blank('video'), platforms: ['douyin'] })
  queue.pump()
  await settle()
  const result = store.job(job.id).deliveries[0]
  assert.equal(result.state, 'unknown')
  assert.match(result.message, /扫码.*连接中断.*原账号/)
  assert.doesNotMatch(result.message, /private browser error/)
})
test(
  'Windows DPAPI preserves Unicode session data',
  { skip: process.platform !== 'win32' },
  async () => {
    const text = JSON.stringify({ content: '测试登录', random: randomUUID() })
    const ciphertext = await seal(text)
    assert.notEqual(ciphertext, text)
    assert.equal(await seal(ciphertext, true), text)
  },
)
