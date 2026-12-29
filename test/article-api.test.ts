import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { server } from '../src/server.ts'
import { ArticleClient, docBody } from '../src/article-api/client.ts'
import type { Request, Reply } from '../src/article-api/transport.ts'
import { launch } from '../src/browser.ts'
import { regularRequirements } from '../src/publish-requirements.ts'
import { richArticle } from '../src/workspace/format.ts'
import { draft } from '../src/workspace/draft.ts'
import { issues, resolved, specFor } from '../src/shared.ts'

const platforms = ['devto', 'github', 'wordpress', 'qiita'] as const
const secret = 'test-only-credential'
const input = {
  devto: { token: secret },
  github: { cli: true, target: 'org/project' },
  wordpress: { target: 'https://blog.example.org', user: 'Ada', token: secret },
  qiita: { token: secret },
}
const content = {
  kind: 'article',
  title: 'How a tool finds its docs',
  body: '## Example\n\nRun the CLI.\n\n![sample](https://example.org/photo.png)',
  platforms: [...platforms],
  variants: {
    devto: { canonicalUrl: 'https://blog.example.org/docs/', tags: ['docs', 'cli'] },
    github: { articleSlug: 'docs-demo' },
    wordpress: { summary: 'Test summary' },
    qiita: { tags: ['CLI'], title: '技術記事のテスト' },
  },
}
const sha = 'a'.repeat(40),
  path = 'docs/articles/docs-demo.md'
function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'geo-tech-'))
  const svc = server(dir, 17671)
  t.after(async () => {
    await svc.app.close()
    rmSync(dir, { force: true, recursive: true })
  })
  const token = readFileSync(join(dir, 'api-token'), 'utf8').trim()
  const writes: Request[] = [],
    reads: Request[] = []
  const control = { state: 'ok', account: 1 }
  const fixtures = new Map<string, Reply['data']>()
  svc.queue.articles = new ArticleClient(async (r) => {
    const u = new URL(r.url)
    const gh = u.hostname === 'api.github.com',
      wp = u.hostname === 'blog.example.org',
      dev = u.hostname === 'dev.to'
    assert(gh || wp || dev || u.hostname === 'qiita.com')
    const ok = (data: Reply['data']) => ({ status: 200, data })
    if (!r.body) {
      if (u.pathname === '/user') return ok({ login: 'ada', id: control.account })
      if (u.pathname === '/repos/org/project')
        return ok({
          id: 410,
          full_name: 'org/project',
          default_branch: 'main',
          permissions: { push: true },
          archived: false,
        })
      if (u.pathname.endsWith('/branches/main')) return ok({ name: 'main' })
      if (u.pathname.endsWith('/users/me'))
        return ok(
          wp
            ? { id: 9, name: 'Ada', capabilities: { publish_posts: true } }
            : { username: 'ada', id: 1 },
        )
      if (u.pathname.endsWith('/authenticated_user')) return ok({ permanent_id: 94, id: 'ada' })
      reads.push(r)
      assert(!r.headers.Authorization && !r.headers['api-key'] && !r.cli)
      const f = fixtures.get(u.hostname)!
      if (control.state === 'mismatch') return ok({ ...f, body_markdown: 'different' })
      return ok(f)
    }
    writes.push(r)
    if (control.state === 'timeout') throw Error('connection closed')
    if (control.state === 'reject') return { status: 422, data: { error: secret } }
    const body = JSON.parse(r.body)
    let data: Reply['data']
    if (gh) {
      assert.equal(r.method, 'PUT')
      assert.equal(body.sha, undefined)
      assert.equal(body.branch, 'main')
      assert.equal(u.pathname, '/repos/org/project/contents/' + path)
      const file = {
        path,
        sha,
        encoding: 'base64',
        content: body.content,
        html_url: 'https://github.com/org/project/blob/main/' + path,
      }
      fixtures.set(u.hostname, file)
      return { status: 201, data: { content: file, commit: { sha } } }
    } else if (wp) {
      assert.equal(body.status, 'publish')
      assert(r.headers.Authorization.startsWith('Basic '))
      data = {
        id: 3,
        link: 'https://blog.example.org/docs/',
        author: 9,
        status: 'publish',
        title: { rendered: body.title },
        content: { rendered: body.content },
      }
    } else if (dev) {
      assert.equal(r.headers['api-key'], secret)
      const a = body.article
      data = {
        ...a,
        id: 2,
        published_at: '2026-01-02',
        url: 'https://dev.to/ada/example-test',
        user: { username: 'ada' },
      }
    } else {
      assert.equal(r.headers.Authorization, 'Bearer ' + secret)
      const id = 'e'.repeat(20)
      data = { ...body, id, user: { id: 'ada' }, url: 'https://qiita.com/ada/items/' + id }
    }
    fixtures.set(u.hostname, data)
    return {
      status: 201,
      data: control.state === 'wrong-owner' ? { ...data, user: { username: 'another' } } : data,
    }
  })
  async function request(
    endpoint: string,
    payload?: object,
    status = 200,
    key = randomUUID(),
    snapshot?: string,
  ) {
    const res = await svc.app.inject({
      url: '/api/' + endpoint,
      method: payload ? 'POST' : 'GET',
      payload,
      headers: {
        host: '127.0.0.1:17671',
        authorization: 'Bearer ' + token,
        'idempotency-key': key,
        ...(snapshot ? { 'x-checked-draft': snapshot } : {}),
      },
    })
    assert.equal(res.statusCode, status, res.body.slice(0, 180))
    assert(!res.body.includes(secret))
    return res.json()
  }
  const wait = async () => {
    while (svc.queue.tasks.size) await Promise.allSettled([...svc.queue.tasks])
  }
  return { svc, request, writes, reads, control, wait }
}
test('technical publishers validate canonical links, paths, tags and image policy before submitting', () => {
  const d = draft(content)
  const accounts = platforms.map((id) => ({ id, state: 'connected' as const, message: '', updated: 0 }))
  assert.deepEqual(issues(d, accounts, []), [])
  for (const p of platforms) {
    const info = regularRequirements(p, 'article')
    assert.match(info.limits.join(' '), /保留 HTTPS/)
    assert.doesNotMatch(info.limits.join(' '), /原段落上传/)
  }
  assert.equal(resolved(d, 'devto').articleSlug, undefined)
  assert.equal(resolved(d, 'github').canonicalUrl, undefined)
  assert.equal(specFor('devto', 'article').fields.find((f) => f.key === 'tags')?.max, 4)
  assert.throws(
    () => draft({ ...content, variants: { qiita: { canonicalUrl: 'https://example.org' } } }),
    /不接受/,
  )
  const invalid = draft({
    ...content,
    body: '![x](media:12345678-1234-1234-1234-123456789012)',
    variants: {
      devto: { tags: ['Invalid tag'], canonicalUrl: 'https://u:pw@foo.example/path' },
      github: { articleSlug: '../file' },
      qiita: { tags: [] },
    },
  })
  const errors = issues(invalid, accounts, []).join()
  for (const re of [/HTTPS 插图/, /文件名/, /原文地址/, /DEV.to 标签/, /Qiita 请填写标签/])
    assert.match(errors, re)
})
test('four article APIs bind accounts, submit once, check anonymous content, reconcile and surface coverage', async (t) => {
  const { svc, request, wait, writes, reads } = setup(t)
  for (const p of platforms) {
    await request('platforms/' + p + '/login', input[p])
    assert(!svc.store.account(p).session!.includes(secret))
    assert.equal((await request('platforms/' + p + '/verify', {})).state, 'connected')
  }
  const c = await request('check', content)
  assert(c.ok)
  assert.equal(writes.length, 0)
  const key = randomUUID()
  const job = await request('jobs', content, 202, key, c.snapshot)
  await wait()
  const final = await request('jobs/' + job.id)
  assert.equal(final.deliveries.length, 4)
  for (const r of final.deliveries) {
    assert.equal(r.state, 'accepted', r.platform + ' ' + r.message)
    assert.equal(r.visibility, 'public', r.platform)
    assert(r.url && r.workId)
    assert.equal((await request('deliveries/' + r.id + '/reconcile', {})).visibility, 'public')
  }
  assert.equal((await request('jobs', content, 200, key)).id, job.id)
  await request('jobs', content, 409)
  assert.equal(writes.length, 4)
  assert.equal(reads.length, 8)
  const get = (host: string) => JSON.parse(writes.find((w) => new URL(w.url).hostname === host)!.body!)
  assert.equal(get('dev.to').article.canonical_url, content.variants.devto.canonicalUrl)
  assert.equal(get('dev.to').article.body_markdown, content.body)
  assert.equal(get('dev.to').article.published, true)
  assert.equal(get('blog.example.org').content, richArticle(content.body))
  assert.equal(get('blog.example.org').excerpt, 'Test summary')
  assert.equal(Buffer.from(get('api.github.com').content, 'base64').toString(), docBody(draft(content)))
  assert.deepEqual(get('qiita.com').tags, [{ name: 'CLI', versions: [] }])
  assert.equal(get('qiita.com').private, false)
  const { items } = await request('coverage')
  for (const p of platforms) assert.equal(items[p + '/article'].receipt.visibility, 'public')
})
test('wrong identities stop before writing, refusals differ from missing or mismatched receipts', async (t) => {
  const { request, wait, control, writes } = setup(t)
  await request('platforms/wordpress/login', { ...input.wordpress, target: 'http://127.0.0.1' }, 422)
  await request('platforms/github/login', input.github)
  await request('platforms/devto/login', input.devto)
  control.account = 2
  const submit = async (p: 'github' | 'devto', title: string) => {
    const d = { ...content, platforms: [p], title, variants: { [p]: content.variants[p] } }
    const { id } = await request('jobs', d, 202)
    await wait()
    return (await request('jobs/' + id)).deliveries[0]
  }
  assert.equal((await submit('github', 'Not sent')).state, 'expired')
  assert.equal(writes.length, 0)
  for (const [mode, expected] of [
    ['reject', 'failed'],
    ['wrong-owner', 'unknown'],
    ['timeout', 'unknown'],
    ['mismatch', 'accepted'],
  ]) {
    control.state = mode
    const r = await submit('devto', 'Example ' + mode)
    assert.equal(r.state, expected)
    assert.equal(r.visibility, 'unknown')
    if (mode === 'timeout')
      assert.equal(
        (
          await request('check', {
            ...content,
            title: 'Example ' + mode,
            platforms: ['devto'],
            variants: { devto: content.variants.devto },
          })
        ).duplicates.length,
        1,
      )
  }
  assert.equal(writes.length, 4)
})
test('scheduled API article uses the selected extra account only after the due time', async (t) => {
  const { request, wait, svc, writes } = setup(t)
  const accounts = await request('accounts', {
    platform: 'devto',
    label: 'Author',
    article: input.devto,
  })
  const author = accounts.profiles.find((a: { label: string }) => a.label === 'Author')
  const due = Date.now() + 600000
  const target = {
    platform: 'devto',
    profile: author.id,
    executor: 'local',
    zone: 'UTC',
    localTime: new Date(due).toISOString().slice(0, 16),
  }
  const batch = {
    content: { ...content, platforms: ['devto'], variants: { devto: content.variants.devto } },
    targets: [target],
  }
  const { confirmation } = await request('dispatches/preview', batch)
  await request('dispatches', { ...batch, confirmation })
  assert.equal(writes.length, 0)
  svc.workers.calendar.tick(due + 10)
  await wait()
  assert.equal(writes.length, 1)
  assert.equal(svc.store.history()[0].deliveries[0].visibility, 'public')
})
test('workbench exposes four article accounts, keeps credentials out of page data, and presents API requirements', async (t) => {
  const { svc, request } = setup(t)
  const url = await svc.app.listen({ host: '127.0.0.1', port: 17671 })
  const b = await launch()
  t.after(() => b.close())
  const p = await b.newPage()
  const errors: string[] = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(7000)
  await p.goto(url)
  await p.getByRole('button', { name: '平台账号', exact: true }).click()
  const rows = p.locator('.manage').filter({ hasText: /DEV\.to|GitHub|WordPress|Qiita/ })
  await rows.first().waitFor()
  assert.equal(await rows.count(), 4)
  await rows.filter({ hasText: 'DEV.to' }).getByRole('button', { name: '连接 API' }).click()
  await p.getByLabel('DEV API Key').fill(secret)
  await p.getByRole('button', { name: '验证并连接' }).click()
  await p.locator('dialog[open]').waitFor({ state: 'hidden' })
  assert(!(await p.content()).includes(secret))
  assert.equal(
    (await request('platforms?kind=article&region=global')).accounts.find(
      (a: { id: string }) => a.id === 'devto',
    ).state,
    'connected',
  )
  await p.goto(url + '/#requirements/github')
  await p.getByRole('heading', { name: 'GitHub', exact: true }).waitFor()
  assert.deepEqual(errors, [])
})
