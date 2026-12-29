import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { server } from '../src/server.ts'
import { launch } from '../src/browser.ts'
import { ArticleClient } from '../src/article-api/client.ts'

test(
  'stdio MCP imports only allowed media, previews, submits the checked snapshot once and reads receipts',
  { timeout: 30000 },
  async (t) => {
    const home = mkdtempSync(join(tmpdir(), 'geo-stdio-'))
    const root = join(home, '成品')
    mkdirSync(root)
    const published: string[] = []
    const cloud = new Map<string, Buffer>()
    const service = server(
      join(home, '.easy-geo'),
      17696,
      {
        login: async () => '',
        verify: async (_, s) => s,
        close: async () => {},
        publish: async (p, session, d, files, commit) => {
          assert.equal(files.length, 1)
          assert.equal(d.body, '完整文案')
          published.push(p)
          commit()
          return session
        },
      },
      undefined,
      undefined,
      {
        token: '',
        invoke: async ([op, from, to]) => {
          if (op === 'whoami') return { authenticated: true, has_valid_token: true }
          if (op === 'ls')
            return Array.from(cloud, ([name, file]) => ({
              name,
              path: name,
              isdir: false,
              size: file.length,
              fsid: '234',
            }))
          if (op === 'upload') {
            cloud.set(to, readFileSync(from))
            return { code: 0, data: { action: 'created', saved_path: to } }
          }
          if (op === 'download') {
            writeFileSync(to, cloud.get(from)!)
            return { code: 0 }
          }
          throw Error('unexpected cloud operation')
        },
      },
    )
    const { store, app, queue } = service
    store.setAccount('weibo', 'connected', '', 'mock-session')
    await app.listen({ host: '127.0.0.1', port: 17696 })
    service.start()
    const script = join(home, 'geo.mjs')
    writeFileSync(
      script,
      readFileSync('skills/easy-geo/scripts/geo.mjs', 'utf8').replaceAll(
        '127.0.0.1:17321',
        '127.0.0.1:17696',
      ),
    )
    copyFileSync('skills/easy-geo/scripts/mcp.mjs', join(home, 'mcp.mjs'))
    const child = spawn(process.execPath, [script, 'mcp', root], {
      env: { ...process.env, USERPROFILE: home, HOME: home },
      windowsHide: true,
    })
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
    t.after(async () => {
      child.stdin.end()
      child.kill()
      await app.close()
      rmSync(home, { recursive: true, force: true })
    })
    const secret = readFileSync(join(home, '.easy-geo', 'api-token'), 'utf8').trim()
    let index = 0
    async function call(method: string, params: object = {}) {
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++index, method, params }) + '\n')
      const { value } = await lines.next()
      assert.ok(value)
      assert.ok(!value.includes(secret) && !value.includes('mock-session'))
      const msg = JSON.parse(value)
      assert.equal(msg.id, index)
      return msg
    }
    const tool = async (name: string, args: object = {}, failed = false) => {
      const { result } = await call('tools/call', { name, arguments: args })
      const text = result.content[0].text
      assert.equal(!!result.isError, failed, text)
      return failed ? text : JSON.parse(text)
    }
    assert.equal(
      (await call('initialize', { protocolVersion: '2025-06-18' })).result.protocolVersion,
      '2025-06-18',
    )
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
    const available = (await call('tools/list')).result.tools
    assert.equal(available.length, 12)
    assert.equal(
      available.find((v: { name: string }) => v.name === 'geo_baidu_upload').annotations.openWorldHint,
      true,
    )
    assert.equal((await tool('geo_baidu_status')).drive, true)
    await tool('geo_baidu_upload', { localPath: '../.easy-geo/api-token', confirmed: true }, true)
    writeFileSync(join(root, '普通 文件.txt'), '原文')
    await tool('geo_baidu_upload', { localPath: '普通 文件.txt', confirmed: false }, true)
    assert.equal(cloud.size, 0)
    const up = await tool('geo_baidu_upload', { localPath: '普通 文件.txt', confirmed: true })
    assert.equal(up.files, 1)
    assert.equal((await tool('geo_baidu_list')).items[0].name, up.remotePath)
    const transfer = { remotePath: up.remotePath, localDir: '下载', confirmed: true }
    await tool('geo_baidu_download', { ...transfer, localDir: '../其他' }, true)
    const downloaded = await tool('geo_baidu_download', transfer)
    assert.equal(downloaded.submitted, false)
    assert.equal(readFileSync(join(root, '下载', '普通 文件.txt'), 'utf8'), '原文')
    assert.equal(store.history().length, 0)
    assert.equal((await call('tools/call', { name: 'shell' })).error.code, -32602)
    assert.equal(
      (await tool('geo_platforms', { kind: 'photo' })).find((a: { id: string }) => a.id === 'weibo')
        .state,
      'connected',
    )
    assert.equal((await tool('geo_options', { kind: 'photo', platform: 'weibo' })).specs[0].id, 'weibo')
    const technical = (await tool('geo_platforms', { kind: 'article' })).filter(
      (p: { provider: string }) => p.provider === 'articleApi',
    )
    assert.deepEqual(
      technical.map((p: { id: string }) => p.id),
      ['devto', 'github', 'wordpress', 'qiita'],
    )
    const dev = (await tool('geo_options', { kind: 'article', platform: 'devto' })).specs[0]
    assert(dev.fields.some((f: { key: string }) => f.key === 'canonicalUrl'))
    copyFileSync('web/icons/zhihu.png', join(root, '封面 图.png'))
    copyFileSync('web/icons/zhihu.png', join(home, 'private.png'))
    await tool('geo_upload', { path: '../private.png' }, true)
    await tool('geo_upload', { path: '../.easy-geo/api-token' }, true)
    writeFileSync(join(root, '文章.md'), '# 标题\n\n正文\n\n![图](封面%20图.png)')
    const imported = await tool('geo_import_markdown', { path: '文章.md' })
    assert.equal(imported.submitted, false)
    assert.match(imported.draft.body, /media:/)
    const media = await tool('geo_upload', { path: '封面 图.png' })
    assert.equal(media.submitted, false)
    const draft = {
      kind: 'photo',
      title: '原始标题',
      body: '完整文案',
      media: [media.id],
      platforms: ['weibo'],
    }
    const invalid = await tool('geo_check', { draft: { ...draft, media: [] } })
    assert.equal(invalid.ok, false)
    assert.equal(invalid.requestId, undefined)
    const stale = await tool('geo_check', { draft })
    store.setAccount('weibo', 'connected', '', 'different-session')
    assert.match(
      await tool('geo_submit', { requestId: stale.requestId, confirmed: true }, true),
      /账号已改变/,
    )
    const check = await tool('geo_check', { draft })
    assert.equal(check.ok, true)
    const submit = { requestId: check.requestId, confirmed: true }
    await tool('geo_submit', { ...submit, confirmed: false }, true)
    await tool('geo_submit', { ...submit, draft: { ...draft, platforms: ['douyin'] } }, true)
    assert.equal(store.history().length, 0)
    const first = await tool('geo_submit', submit)
    while (queue.tasks.size) await Promise.all(queue.tasks)
    assert.equal((await tool('geo_submit', submit)).id, first.id)
    assert.deepEqual(published, ['weibo'])
    assert.equal((await tool('geo_status', { jobId: first.id })).deliveries[0].state, 'accepted')
    assert.equal((await tool('geo_recent')).length, 1)
    assert.equal((await tool('geo_check', { draft })).requestId, undefined)
    const article = {
      kind: 'article',
      platforms: ['devto'],
      title: 'Test setup',
      body: '## Local test\n\nTest body',
    }
    let writes = 0
    queue.articles = new ArticleClient(async (r) => {
      assert.equal(new URL(r.url).hostname, 'dev.to')
      if (r.url.endsWith('/users/me')) return { status: 200, data: { id: 17, username: 'reader' } }
      if (r.body) {
        writes++
        assert.equal(JSON.parse(r.body).article.body_markdown, article.body)
      } else assert(!r.headers['api-key'])
      return {
        status: r.body ? 201 : 200,
        data: {
          id: 71,
          user: { username: 'reader' },
          url: 'https://dev.to/reader/test-setup-abc',
          title: article.title,
          body_markdown: article.body,
          published_at: '2026-01-01',
        },
      }
    })
    await queue.connectArticle('devto', { token: 'mock-session' })
    const preflight = await tool('geo_check', { draft: article })
    assert.equal(preflight.ok, true)
    const confirmed = { requestId: preflight.requestId, confirmed: true }
    const job = await tool('geo_submit', confirmed)
    while (queue.tasks.size) await Promise.all(queue.tasks)
    assert.equal((await tool('geo_submit', confirmed)).id, job.id)
    const [receipt] = (await tool('geo_status', { jobId: job.id })).deliveries
    assert.equal(writes, 1)
    assert.equal(receipt.state, 'accepted')
    assert.equal(receipt.visibility, 'public')
    assert.equal(receipt.url, 'https://dev.to/reader/test-setup-abc')
  },
)

test('upload page shows a usable plugin configuration without including secrets', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'geo-config-'))
  const { app, store } = server(dir, 17697)
  t.after(async () => {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const base = await app.listen({ host: '127.0.0.1', port: 17697 })
  const browser = await launch()
  t.after(() => browser.close())
  const p = await browser.newPage({ viewport: { width: 1366, height: 860 } })
  p.setDefaultTimeout(6000)
  await p.goto(base)
  await p.getByRole('button', { name: '上传视频' }).waitFor()
  assert.equal(await p.getByText(/生成全部文案|分平台写稿|运营助手/).count(), 0)
  if (process.env.EASY_GEO_SCREEN_DIR)
    await p.screenshot({ path: join(process.env.EASY_GEO_SCREEN_DIR, 'upload.png') })
  await p.getByRole('button', { name: '外部工具接入' }).click()
  await p.getByPlaceholder('填写本机文件夹的绝对路径').fill(dir)
  const value = await p.locator('.integration-snippet pre').nth(1).innerText()
  const cfg = JSON.parse(value).mcpServers['easy-geo']
  assert.equal(cfg.command, process.execPath)
  assert.deepEqual(cfg.args, [join(process.cwd(), 'skills/easy-geo/scripts/geo.mjs'), 'mcp', dir])
  assert.ok(
    !(await p.locator('body').innerText()).includes(readFileSync(join(dir, 'api-token'), 'utf8').trim()),
  )
  await p.setViewportSize({ width: 375, height: 800 })
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.equal(store.history().length, 0)
})
