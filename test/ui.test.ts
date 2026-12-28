import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { server } from '../src/server.ts'
import { launch } from '../src/browser.ts'
import { StepError } from '../src/platforms/tools.ts'

test('workbench: login, select compatible accounts, upload, reload draft, send one batch and retry failed target', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'easy-geo-ui-'))
  const calls: string[] = []
  const service = server(dir, 17491, {
    verify: async (id, session) => session,
    login: async (id) => 'test-only-' + id,
    async publish(id, session, d, files, commit) {
      assert.equal(session, 'test-only-' + id)
      assert.equal(files.length, 1)
      assert.equal(d.title, '雨天散步')
      calls.push(id)
      if (id === 'weibo' && calls.filter((x) => x === 'weibo').length === 1)
        throw new StepError('模拟素材错误')
      commit()
      return session
    },
    close: async () => {},
  })
  t.after(async () => {
    await service.app.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const base = await service.app.listen({ host: '127.0.0.1', port: 17491 })
  service.start()
  const browser = await launch()
  t.after(() => browser.close())
  const p = await browser.newPage()
  p.setDefaultTimeout(10000)
  const errors: string[] = []
  p.on('pageerror', (e) => errors.push(e.message))
  const click = async (name: string) => p.getByRole('button', { name, exact: true }).click()
  await p.goto(base)
  await click('图文')
  for (const name of ['小红书', '微博']) {
    const row = p.locator('.platform').filter({ hasText: name })
    await row.getByRole('button', { name: '登录', exact: true }).click()
    await row.getByText('已登录').waitFor()
  }
  await click('全选已登录')
  await p.locator('input[type=file]').setInputFiles('web/icons/zhihu.png')
  await p.locator('.file').waitFor()
  await p.locator('.editor-title input').fill('雨天散步')
  await p.locator('textarea').fill('周末的街角')
  await click('保存草稿')
  await p.getByText(/已保存图文/).waitFor()
  await p.reload()
  await click('图文')
  await p.locator('.file').waitFor()
  await click('发布到 2 个平台')
  await p.getByText('模拟素材错误').waitFor()
  assert.equal(service.store.history().length, 1)
  assert.deepEqual(calls, ['xiaohongshu', 'weibo'])
  await click('重试')
  await p.getByText(/2 \/ 2 个平台已接收/).waitFor()
  assert.deepEqual(calls, ['xiaohongshu', 'weibo', 'weibo'])
  assert.deepEqual(errors, [])
  await p.setViewportSize({ width: 375, height: 830 })
  for (const name of ['平台账号', '内容发布', '发布记录']) {
    await click(name)
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  }
})
