import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { server } from '../src/server.ts'
import { blank, catalog } from '../src/shared.ts'
import { launch } from '../src/browser.ts'
import { formats } from '../src/direct/catalog.ts'
import type { Coverage } from '../src/workspace/coverage.ts'

const port = 17662
const headers = { host: '127.0.0.1:' + port, 'x-easy-geo': 'web', 'sec-fetch-site': 'same-origin' }
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'geo-coverage-'))
  const { app, store } = server(dir, port, {
    login: async () => assert.fail('no login'),
    verify: async (_, s) => s,
    publish: async () => assert.fail('no real publish'),
    trial: async () => {},
    close: async () => {},
  })
  t.after(async () => {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const read = async () => {
    const res = await app.inject({ method: 'GET', url: '/api/coverage', headers })
    assert.equal(res.statusCode, 200)
    assert.doesNotMatch(res.body, /PRIVATE/)
    return res.json<{ items: Coverage; warning: string }>()
  }
  const notes = (data: unknown) => writeFileSync(join(dir, 'platform-checks.json'), JSON.stringify(data))
  const video = () =>
    store.create(randomUUID(), {
      ...blank('video'),
      platforms: ['douyin'],
      title: 'PRIVATE title',
      body: 'PRIVATE body',
    })
  return { app, store, read, notes, video }
}

test('coverage isolates local checks by delivery, attempt and channel and excludes private content', async (t) => {
  const { app, store, read, notes, video } = fixture(t)
  const denied = await app.inject({ url: '/api/coverage', headers: { host: headers.host } })
  assert.equal(denied.statusCode, 401)
  assert.deepEqual(await read(), { items: {}, warning: '' })
  store.setAccount('douyin', 'connected', '', 'PRIVATE session')
  const job = video()
  store.mark(job.id, 'douyin', 'failed', 'PRIVATE message')
  const check = {
    platform: 'douyin',
    kind: 'video',
    delivery: job.deliveries[0].id,
    attempt: 1,
    stage: 'prepared',
    note: '试填已完成',
    at: Date.now(),
  }
  notes([
    check,
    { ...check, platform: 'weibo', kind: 'post' },
    { platform: 'csdn', kind: 'article', stage: 'declaration', note: '待确认', at: Date.now() },
  ])
  const first = (await read()).items
  assert.equal(first['douyin/video'].check?.note, check.note)
  assert.equal(first['csdn/article'].check?.stage, 'declaration')
  assert.equal(first['weibo/post'], undefined)
  notes([
    check,
    { platform: 'csdn', kind: 'article', stage: 'prepared', note: '官网已试填，未发布', at: Date.now() },
    { platform: 'weibo', kind: 'post', stage: 'published', note: '缺少回执', at: Date.now() },
  ])
  const prepared = (await read()).items
  assert.equal(prepared['csdn/article'].check?.stage, 'prepared')
  assert.equal(prepared['csdn/article'].receipt, undefined)
  assert.equal(prepared['weibo/post'], undefined)
  store.mark(job.id, 'douyin', 'queued')
  store.mark(job.id, 'douyin', 'failed')
  const retried = (await read()).items['douyin/video']
  assert.equal(retried.receipt?.attempt, 2)
  assert.equal(retried.check, undefined)
  notes([{ ...check, attempt: 2, at: Date.now() }])
  assert.equal((await read()).items['douyin/video'].check?.note, check.note)
  const newer = video()
  store.mark(newer.id, 'douyin', 'accepted')
  store.mark(video().id, 'douyin', 'canceled')
  const latest = (await read()).items['douyin/video']
  assert.equal(latest.receipt?.id, newer.deliveries[0].id)
  assert.equal(latest.check, undefined)
  assert.equal(latest.verified, undefined)
  const previousId = newer.deliveries[0].id!
  store.ledger.proof(previousId, { workId: '123456789' }, 'platform')
  notes([{ ...check, delivery: previousId, at: Date.now(), stage: 'published', note: '后台已发布' }])
  const next = video()
  store.mark(next.id, 'douyin', 'unknown')
  const separate = (await read()).items['douyin/video']
  assert.equal(separate.receipt?.state, 'unknown')
  assert.equal(separate.check, undefined)
  assert.equal(separate.verified?.id, previousId)
  store.mark(next.id, 'douyin', 'accepted')
  const insert = store.db.prepare(
    'INSERT INTO direct_results(id,signature,slot,owner,result,updated) VALUES(?,?,?,?,?,?)',
  )
  for (const [i, state] of ['failed', 'accepted'].entries())
    insert.run(
      randomUUID(),
      'PRIVATE signature',
      'slot',
      'PRIVATE owner',
      JSON.stringify({
        network: 'instagram',
        format: 'reel',
        state,
        label: 'PRIVATE label',
        message: 'PRIVATE info',
      }),
      100 + i,
    )
  notes([{ invalid: true }])
  const data = await read()
  assert.ok(data.warning)
  assert.equal(data.items['douyin/video'].receipt?.state, 'accepted')
  assert.deepEqual(data.items['direct/instagram/reel'].direct, { state: 'accepted', updated: 101 })
  assert.equal(data.items['instagram/video'], undefined)
})

test('a successful trial can be recorded without a delivery and never counts as a submission', async (t) => {
  const { app, store, read } = fixture(t)
  store.setAccount('wechat', 'connected', '', 'PRIVATE session')
  const content = {
    ...blank('article'),
    platforms: ['wechat' as const],
    title: '示例文章标题',
    body: '这是一篇用于离线测试的公众号文章。',
  }
  const res = await app.inject({
    method: 'POST',
    url: '/api/trial',
    headers,
    payload: { confirmUpload: true, content },
  })
  assert.equal(res.statusCode, 200, res.body)
  assert.equal(res.json().submitted, false)
  assert.equal(store.history().length, 0)
  assert.equal((await read()).items['wechat/article'].check?.stage, 'prepared')
  const saved = store.create(randomUUID(), content)
  store.mark(saved.id, 'wechat', 'drafted')
  const current = (await read()).items['wechat/article']
  assert.equal(current.check, undefined)
  assert.equal(current.receipt?.state, 'drafted')
})

test('support screen separates the catalog from verified outcomes, filters and opens the exact receipt', async (t) => {
  const { app, store, video, notes } = fixture(t)
  store.setAccount('douyin', 'connected', '', 'PRIVATE session')
  const job = video()
  store.mark(job.id, 'douyin', 'unknown')
  notes([
    {
      platform: 'douyin',
      kind: 'video',
      delivery: job.deliveries[0].id,
      attempt: 1,
      stage: 'prepared',
      note: '原投稿仍待核实',
      at: Date.now(),
    },
  ])
  const base = await app.listen({ host: '127.0.0.1', port })
  const b = await launch()
  t.after(() => b.close())
  const p = await b.newPage({ viewport: { width: 390, height: 844 } })
  p.setDefaultTimeout(9000)
  await p.goto(base + '/#support')
  await p.locator('.cv-row').first().waitFor()
  const total =
    catalog.reduce((n, v) => n + v.kinds.filter((k) => v.id !== 'youtube' || k === 'video').length, 0) +
    Object.values(formats).flat().length
  assert.equal(await p.locator('.cv-row').count(), catalog.length)
  assert.equal(await p.locator('.cv-tag').count(), total)
  assert.equal(await p.locator('.cv-received strong').innerText(), '0')
  assert.equal(await p.locator('.cv-none strong').innerText(), String(total - 1))
  await p.getByLabel('筛选发布方式').selectOption('direct')
  await p.getByLabel('搜索平台或内容').fill('Instagram')
  assert.equal(await p.locator('.cv-tag').count(), formats.instagram.length)
  await p.getByRole('button', { name: '重置', exact: true }).click()
  await p.getByLabel('仅已连接').check()
  await p.locator('.cv-stats .cv-prepared').click()
  assert.equal(await p.locator('.cv-row').count(), 1)
  await p.locator('.cv-line').click()
  await p.getByText('原投稿仍待核实', { exact: true }).waitFor()
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const loaded = p.waitForResponse((r) => r.url() === base + '/api/deliveries/' + job.deliveries[0].id)
  await p.getByRole('button', { name: '查看回执' }).click()
  assert.equal((await loaded).status(), 200)
  await p.getByRole('region', { name: '作品与核实记录' }).waitFor()
  assert.equal(store.history().length, 1)
})
