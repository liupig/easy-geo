import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { server } from '../src/server.ts'
import { blank, catalog } from '../src/shared.ts'

// In-process requests only. Do not start the worker or touch the user's publishing queue.
const dir = mkdtempSync(join(tmpdir(), 'easy-geo-publish-check-'))
try {
  const { app, store } = server(dir, 17321)
  try {
    const headers = {
      host: '127.0.0.1:17321',
      authorization: 'Bearer ' + readFileSync(join(dir, 'api-token'), 'utf8').trim(),
    }
    for (const url of ['/', '/app.js', '/app.css', '/logo.svg']) {
      const res = await app.inject({ url, headers })
      assert.equal(res.statusCode, 200, url)
      assert.ok(res.rawPayload.length, url)
      if (url === '/') assert.match(res.body, /src="\/app\.js"/)
    }
    const config = await app.inject({ url: '/api/integration', headers })
    assert.equal(config.statusCode, 200)
    const { node, script, skill } = config.json()
    assert.equal(node, process.execPath)
    assert.equal(script, join(skill, 'scripts', 'geo.mjs'))
    for (const file of ['SKILL.md', 'agents/openai.yaml', 'scripts/geo.mjs', 'scripts/mcp.mjs'])
      assert.ok(existsSync(join(skill, file)), file)
    const list = await app.inject({ url: '/api/platforms', headers })
    assert.equal(list.statusCode, 200)
    assert.deepEqual(
      list.json().platforms.map((p: { id: string }) => p.id),
      catalog.map((p) => p.id),
    )
    const payload = { ...blank('post'), platforms: ['weibo'], body: '离线校验' }
    const saved = await app.inject({ method: 'PUT', url: '/api/drafts', headers, payload })
    assert.equal(saved.statusCode, 200)
    assert.equal(store.drafts()[0].body, payload.body)
    const check = await app.inject({ method: 'POST', url: '/api/check', headers, payload })
    assert.equal(check.statusCode, 200)
    assert.equal(check.json().previews.weibo.body, payload.body)
    assert.equal(store.history().length, 0)
    console.log(
      '发布工作台自检通过 · 网页、' + catalog.length + ' 个平台、外部工具、草稿与预览 · 未投稿',
    )
  } finally {
    await app.close()
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
