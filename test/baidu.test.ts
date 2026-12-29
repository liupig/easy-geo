import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { server } from '../src/server.ts'
import { blank } from '../src/shared.ts'
import { launch } from '../src/browser.ts'
import { parseDriveJson } from '../src/baidu/cli.ts'
import type { BaiduOptions } from '../src/baidu/routes.ts'

const png = readFileSync('web/icons/zhihu.png')
const image = { name: '教程插图.png', key: '9242345234234523543', size: png.length }
const entry = {
  server_filename: image.name,
  fsid: image.key,
  size: png.length,
  isdir: false,
  path: '/apps/bdpan/' + image.name,
}
const share = { source: 'share', link: 'https://pan.baidu.com/s/1ab_C-d?pwd=Ab12' }
const chosen = { ...image, confirm: true }
function fixture(t: TestContext, opts: BaiduOptions = {}, port = 17749) {
  const dir = mkdtempSync(join(tmpdir(), 'geo-baidu-'))
  const commands: string[][] = []
  const posts: string[][] = []
  const service = server(
    dir,
    port,
    {
      login: async () => '',
      verify: async (_, s) => s,
      close: async () => {},
      publish: async (_, s, _draft, files, commit) => {
        posts.push(files)
        commit()
        return s
      },
    },
    undefined,
    undefined,
    {
      token: '',
      invoke: async (args) => {
        commands.push(args)
        const [op, second, dest] = args
        if (op === 'whoami') return { authenticated: true, has_valid_token: true, token: 'hidden' }
        if (op === 'ls') {
          const parent = second.startsWith('--') ? '' : second + '/'
          return [{ ...entry, path: '/apps/bdpan/' + parent + image.name, return_url: 'private' }]
        }
        if (op === 'upload')
          return { code: 0, data: { action: 'renamed', saved_path: '我的应用数据/bdpan/插图-1.png' } }
        if (op === 'mkdir') return { status: 'ok' }
        if (op === 'transfer' && second === 'list')
          return {
            code: 0,
            data: {
              list: [{ ...entry, fs_id: image.key, fsid: undefined, path: '/原文件/' + image.name }],
              has_more: false,
            },
          }
        if (op === 'transfer' && second === 'select') return { status: 'submitted', task_id: '123' }
        if (op === 'download') {
          writeFileSync(dest, png)
          return { code: 0, data: { local: dest } }
        }
        throw new Error('Unexpected bdpan request')
      },
      ...opts,
    },
  )
  const headers = {
    host: '127.0.0.1:' + port,
    authorization: 'Bearer ' + readFileSync(join(dir, 'api-token'), 'utf8'),
  }
  async function request(path: string, payload?: object, status = 200) {
    const res = await service.app.inject({
      method: payload ? 'POST' : 'GET',
      url: '/api/' + path,
      headers: { ...headers, 'idempotency-key': randomUUID() },
      payload,
    })
    assert.equal(res.statusCode, status, path + ' ' + res.body)
    return res.json()
  }
  t.after(async () => {
    await service.app.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return { ...service, commands, request, posts, dir, port }
}

test('百度网盘导入只保存本机素材，确认后两站共用一份下载，备份只接收已入库的 ID', async (t) => {
  const { store, request, commands, posts, queue, dir } = fixture(t)
  assert.deepEqual(await request('baidu'), { connected: true, open: false })
  const list = await request('baidu/list', { source: 'drive', path: '成品' })
  assert.deepEqual(list.items, [{ ...image, dir: false, path: '成品/' + image.name }])
  const m = await request('baidu/import', { source: 'drive', path: '成品', ...chosen }, 201)
  assert.deepEqual(readFileSync(store.file(m.id)), png)
  assert.ok(store.db.prepare('SELECT hash FROM media_digests WHERE id=?').get(m.id))
  assert.equal(
    readdirSync(dir).some((n) => n.startsWith('baidu-import-')),
    false,
  )
  assert.equal(store.history().length, 0)
  assert.deepEqual(posts, [])
  await request('baidu/upload', { id: m.id, confirm: true, path: 'not-allowed' }, 400)
  await request('baidu/upload', { id: m.id }, 400)
  assert.equal((await request('baidu/upload', { id: m.id, confirm: true })).name, '插图-1.png')
  assert.deepEqual(commands.at(-1), ['upload', store.file(m.id), image.name])
  store.setAccount('weibo', 'connected', '', 'weibo')
  store.setAccount('bilibili', 'connected', '', 'bili')
  const draft = {
    ...blank('photo'),
    platforms: ['weibo', 'bilibili'],
    media: [m.id],
    body: '离线验证：原图说明',
    title: '教程配图',
  }
  const pre = await request('check', draft)
  assert.deepEqual(pre.errors, [])
  assert.deepEqual(posts, [])
  await request('jobs', draft, 202)
  while (queue.tasks.size) await Promise.all([...queue.tasks])
  assert.deepEqual(posts, [[store.file(m.id)], [store.file(m.id)]])
  assert.equal(commands.filter((c) => c[0] === 'download').length, 1)
})

test('分享链接只预览，显式导入才转存选中的文件，保留长 ID 和提取码，不回传凭据', async (t) => {
  assert.equal(parseDriveJson('{"fs_id":9242345234234523543}').fs_id, image.key)
  const { request, commands, store } = fixture(t)
  const listing = await request('baidu/list', share)
  assert.equal(commands.length, 1)
  assert.deepEqual(commands[0].slice(0, 5), [
    'transfer',
    'list',
    'https://pan.baidu.com/s/1ab_C-d',
    '-p',
    'Ab12',
  ])
  assert.doesNotMatch(JSON.stringify(listing), /private|Ab12/)
  await request('baidu/import', { ...share, ...chosen, confirm: false }, 400)
  await request('baidu/import', { ...share, ...chosen, size: 1 }, 409)
  assert.equal(
    commands.some((a) => a[1] === 'select'),
    false,
  )
  const m = await request('baidu/import', { ...share, ...chosen }, 201)
  assert.equal(m.name, image.name)
  const cmd = commands.find((c) => c[1] === 'select')!
  assert.equal(cmd[cmd.indexOf('--fsid') + 1], image.key)
  assert.match(commands.at(-1)![1], /^EasyGEO-[\da-f-]+\/教程插图.png$/)
  assert.equal(store.history().length, 0)
})

test('拒绝外站、目录穿越、错误大小和伪造图片，下载临时文件始终清理', async (t) => {
  let damaged = true
  const { request, store, dir } = fixture(t, {
    invoke: async (args) => {
      if (args[0] === 'ls') return [entry]
      if (args[0] === 'download') {
        writeFileSync(args[2], Buffer.alloc(damaged ? png.length : 2))
        return { code: 0 }
      }
      assert.fail('unexpected command')
    },
  })
  for (const path of ['../secret', '/apps/test', '%2e%2e/x', '--config-path', '..\\bad'])
    await request('baidu/list', { source: 'drive', path }, 400)
  for (const link of [
    'https://pan.baidu.com.evil.test/s/1ABC',
    'http://pan.baidu.com/s/1ABC',
    'https://evil@pan.baidu.com/s/1ABC',
  ])
    await request('baidu/list', { source: 'share', link }, 400)
  await request('baidu/import', { source: 'drive', ...chosen }, 400)
  damaged = false
  await request('baidu/import', { source: 'drive', ...chosen }, 502)
  assert.equal(store.db.prepare('SELECT * FROM media').all().length, 0)
  assert.deepEqual(readdirSync(join(dir, 'media')), [])
  assert.equal(
    readdirSync(dir).some((n) => n.startsWith('baidu-import-')),
    false,
  )
})

test('其他授权目录只信任官方文件信息，拒绝把凭据发给外站，流式导入成功', async (t) => {
  let unsafe = true
  const { request, store } = fixture(t, {
    token: 'private-key',
    request: async (input) => {
      const url = new URL(String(input))
      const method = url.searchParams.get('method')
      if (method === 'list')
        return Response.json({
          errno: 0,
          list: [
            { fs_id: 21, isdir: 0, server_filename: encodeURIComponent(image.name), size: image.size },
          ],
        })
      if (method === 'filemetas')
        return Response.json({
          errno: 0,
          list: [
            { fs_id: 21, filename: image.name, size: png.length, dlink: 'https://d.pcs.baidu.com/file' },
          ],
        })
      if (url.hostname === 'd.pcs.baidu.com') {
        assert.equal(url.searchParams.get('access_token'), 'private-key')
        return Response.redirect(
          unsafe ? 'https://untrusted.example/file' : 'https://cdn.baidupcs.com/ok',
        )
      }
      assert.equal(url.hostname, 'cdn.baidupcs.com')
      assert.ok(!url.searchParams.has('access_token'))
      return new Response(png)
    },
  })
  const pick = { source: 'open', ...chosen, key: '21' }
  const denied = await request('baidu/import', pick, 502)
  assert.doesNotMatch(JSON.stringify(denied), /private-key/)
  unsafe = false
  const m = await request('baidu/import', pick, 201)
  assert.deepEqual(readFileSync(store.file(m.id)), png)
})

test('网盘授权只在确认后请求，拒绝非百度授权页面，不暴露账号凭据', async (t) => {
  let host = 'untrusted.example',
    calls = 0
  const { request } = fixture(t, {
    invoke: async (args) => {
      calls++
      assert.deepEqual(args, ['login', '--auth-confirmed'])
      return {
        code: 2,
        data: {
          status: 'authorization_required',
          auth_url: 'https://' + host + '/authorize',
          token: 'hidden',
        },
      }
    },
  })
  await request('baidu/login', { confirm: false }, 400)
  assert.equal(calls, 0)
  await request('baidu/login', { confirm: true }, 502)
  host = 'openapi.baidu.com'
  assert.deepEqual(await request('baidu/login', { confirm: true }), {
    connected: false,
    url: 'https://openapi.baidu.com/authorize',
  })
})

test('平台账号能连接和断开百度网盘，与内容发布共用授权，断开后停用自动备份', async (t) => {
  let authenticated = false,
    username = '测试网盘',
    logins = 0,
    logouts = 0,
    listings = 0
  const { app, port, store, request } = fixture(
    t,
    {
      invoke: async ([op]) => {
        if (op === 'whoami')
          return { authenticated, has_valid_token: authenticated, username, token: 'hidden' }
        if (op === 'login') {
          if (++logins === 1)
            return {
              code: 2,
              data: {
                status: 'authorization_required',
                auth_url: 'https://openapi.baidu.com/authorize',
              },
            }
          authenticated = true
          return { code: 0, data: { status: 'authenticated' } }
        }
        if (op === 'logout') {
          logouts++
          authenticated = false
          return {}
        }
        assert.equal(op, 'ls')
        assert.ok(authenticated)
        listings++
        return [entry]
      },
    },
    17753,
  )
  const base = await app.listen({ host: '127.0.0.1', port })
  const browser = await launch()
  t.after(() => browser.close())
  const p = await browser.newPage({ viewport: { width: 1366, height: 900 } })
  p.setDefaultTimeout(7000)
  const click = (name: string) => p.getByRole('button', { name, exact: true }).click()
  const card = p.getByRole('region', { name: '百度网盘账号' })
  await p.goto(base + '/#accounts')
  await card.getByText('未连接', { exact: true }).waitFor()
  assert.deepEqual(await request('baidu'), { connected: false, open: false })
  assert.equal(await card.getByText(username).count(), 0)
  if (process.env.EASY_GEO_SCREEN_DIR)
    await p.screenshot({ path: join(process.env.EASY_GEO_SCREEN_DIR, 'baidu-accounts.png') })
  await click('连接百度账号')
  await click('取消')
  assert.equal(logins, 0)
  await click('连接百度账号')
  await click('确认继续')
  await card.getByText('打开百度授权页 ↗').waitFor()
  await p.setViewportSize({ width: 390, height: 844 })
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  if (process.env.EASY_GEO_SCREEN_DIR)
    await p.screenshot({ path: join(process.env.EASY_GEO_SCREEN_DIR, 'baidu-accounts-mobile.png') })
  await click('已授权，检查连接')
  await card.getByText('已连接', { exact: true }).waitFor()
  await card.getByText(username, { exact: true }).waitFor()
  assert.deepEqual(await request('baidu'), { connected: true, open: false, username })
  username = '已更新的账号'
  await p.locator('.refresh-action').click()
  await card.getByText(username, { exact: true }).waitFor()
  assert.equal(listings, 0)
  await click('内容发布')
  assert.equal(new URL(p.url()).hash, '')
  await click('百度网盘')
  await p.getByText(image.name, { exact: true }).waitFor()
  await p.getByText(username, { exact: true }).waitFor()
  await click('备份到网盘')
  await p.getByRole('checkbox', { name: /自动备份/ }).check()
  await click('关闭')
  await p.locator('.bd-active').waitFor()
  await click('平台账号')
  await card.getByText('已连接', { exact: true }).waitFor()
  await card.getByRole('button', { name: '断开连接' }).click()
  await click('取消')
  assert.equal(logouts, 0)
  await card.getByRole('button', { name: '断开连接' }).click()
  await click('确认继续')
  await card.getByText('未连接', { exact: true }).waitFor()
  await click('内容发布')
  assert.equal(await p.locator('.bd-active').count(), 0)
  await click('百度网盘')
  await p.getByRole('button', { name: '连接百度账号' }).waitFor()
  assert.equal(logins, 2)
  assert.equal(logouts, 1)
  assert.equal(listings, 1)
  assert.equal(store.history().length, 0)
})

test('桌面工作台完成模拟授权，从网盘子目录选视频，超限文件不能导入', async (t) => {
  const video = Buffer.from('000000186674797069736f6d00000200', 'hex')
  let loggedIn = false,
    opened = false
  const { app, port, store } = fixture(
    t,
    {
      invoke: async ([op, path, local]) => {
        if (op === 'whoami') return { authenticated: loggedIn, has_valid_token: loggedIn }
        if (op === 'login') {
          if (!opened) {
            opened = true
            return {
              code: 2,
              data: {
                status: 'authorization_required',
                auth_url: 'https://openapi.baidu.com/authorize',
              },
            }
          }
          loggedIn = true
          return { code: 0, data: { status: 'authenticated' } }
        }
        assert.ok(loggedIn)
        if (op === 'ls')
          return path === '样片'
            ? [
                {
                  ...entry,
                  server_filename: '样片.mp4',
                  size: video.length,
                  path: '/apps/bdpan/样片/样片.mp4',
                },
                {
                  ...entry,
                  fsid: '3',
                  server_filename: '过大.mov',
                  size: 3 * 1024 ** 3,
                  path: '/apps/bdpan/样片/过大.mov',
                },
              ]
            : [{ fsid: '2', isdir: true, server_filename: '样片', size: 0, path: '/apps/bdpan/样片' }]
        assert.equal(op, 'download')
        assert.equal(path, '样片/样片.mp4')
        writeFileSync(local, video)
        return { code: 0 }
      },
    },
    17752,
  )
  const base = await app.listen({ host: '127.0.0.1', port })
  const browser = await launch()
  t.after(() => browser.close())
  const p = await browser.newPage({ viewport: { width: 1366, height: 900 } })
  p.setDefaultTimeout(7000)
  const click = (name: string) => p.getByRole('button', { name, exact: true }).click()
  await p.goto(base)
  await click('百度网盘')
  await click('连接百度账号')
  await click('确认继续')
  await p.getByText('打开百度授权页 ↗').waitFor()
  await click('已授权，检查连接')
  await p.getByText('样片', { exact: true }).click()
  await p.getByText('样片.mp4', { exact: true }).click()
  assert.ok(await p.getByRole('button', { name: /过大.mov/ }).isDisabled())
  if (process.env.EASY_GEO_SCREEN_DIR)
    await p.screenshot({ path: join(process.env.EASY_GEO_SCREEN_DIR, 'baidu-video.png') })
  await click('导入到稿件（1）')
  await p.locator('.file[title="样片.mp4"]').waitFor()
  assert.equal(store.history().length, 0)
})

test('百度网盘面板在移动端读取分享、导入稿件并为新图片开启自动备份', async (t) => {
  const { app, port, store, commands } = fixture(t, {}, 17751)
  const base = await app.listen({ host: '127.0.0.1', port })
  const browser = await launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(6500)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await page.goto(base)
  await click('图文')
  await click('百度网盘')
  await page.getByText(image.name, { exact: true }).waitFor()
  await click('分享链接')
  await page.getByLabel('分享链接', { exact: true }).fill(share.link)
  await click('读取分享')
  await page.getByText(image.name, { exact: true }).click()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  if (process.env.EASY_GEO_SCREEN_DIR)
    await page.screenshot({ path: join(process.env.EASY_GEO_SCREEN_DIR, 'baidu-share.png') })
  await click('转存并导入（1）')
  await click('确认继续')
  await page.locator('.file.thumb').first().waitFor()
  await click('百度网盘')
  await click('备份到网盘')
  await page.getByRole('checkbox', { name: /自动备份/ }).check()
  await click('关闭')
  await page
    .locator('#compose-content input[type=file][multiple]')
    .last()
    .setInputFiles({ name: '本机.png', mimeType: 'image/png', buffer: png })
  await page.getByText(/已备份到百度网盘/).waitFor()
  assert.equal(commands.filter((c) => c[0] === 'upload').length, 1)
  assert.equal(store.history().length, 0)
  assert.deepEqual(errors, [])
})
