import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  readdirSync,
  mkdirSync,
  symlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { server } from '../src/server.ts'
import { blank } from '../src/shared.ts'
import { launch } from '../src/browser.ts'
import { parseDriveJson } from '../src/baidu/cli.ts'
import { openWriter } from '../src/baidu/open-upload.ts'
import { baiduConsentMessage } from '../src/baidu/consent.ts'
import { directoryWindow } from '../src/baidu/login-window.ts'
import type { BaiduOptions } from '../src/baidu/routes.ts'
import { folderInput } from '../web/workspace/BaiduFolders.tsx'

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

function localRoot(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'easy-geo-transfer-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('本机网盘直传递归保留普通文件、嵌套及空目录，不覆盖、不创建稿件', async (t) => {
  const root = localRoot(t)
  const cloud = new Map<string, Buffer | null>()
  const { request, posts, store } = fixture(t, {
    invoke: async ([op, from, to]) => {
      if (op === 'ls') {
        const prefix = from === '--start' ? '' : from + '/'
        return Array.from(cloud)
          .filter(([p]) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/'))
          .map(([p, b], i) => ({
            name: p.slice(prefix.length),
            path: '/apps/bdpan/' + p,
            isdir: b === null,
            size: b?.length ?? 0,
            fsid: String(i + 1),
          }))
      }
      if (op === 'mkdir') {
        cloud.set(from, null)
        return { status: 'ok' }
      }
      if (op === 'upload') {
        cloud.set(to, readFileSync(from))
        return { code: 0, data: { action: 'created', saved_path: '/apps/bdpan/' + to } }
      }
      if (op === 'download') {
        writeFileSync(to, cloud.get(from)!)
        return { code: 0 }
      }
      throw Error('unexpected operation')
    },
  })
  const localPath = join(root, '备份 1')
  mkdirSync(join(localPath, '二层', '空目录'), { recursive: true })
  writeFileSync(join(localPath, '二层', '压缩包.bin'), Buffer.from([255, 0, 1]))
  writeFileSync(join(localPath, '说明.txt'), '测试')
  const up = { localPath, folder: '项目/一月', confirm: true }
  const result = await request('baidu/local/upload', up)
  assert.deepEqual(
    [result.remotePath, result.files, result.folders, result.bytes, result.submitted],
    ['项目/一月/备份 1', 2, 3, 9, false],
  )
  await request('baidu/local/upload', up, 409)
  const down = { remotePath: result.remotePath, localDir: join(root, '下载'), confirm: true }
  const d = await request('baidu/local/download', down)
  assert.equal(d.files, 2)
  assert.deepEqual(readdirSync(join(d.localPath, '二层', '空目录')), [])
  assert.deepEqual(readFileSync(join(d.localPath, '二层', '压缩包.bin')), Buffer.from([255, 0, 1]))
  assert.equal(readFileSync(join(d.localPath, '说明.txt'), 'utf8'), '测试')
  await request('baidu/local/download', down, 409)
  assert.equal(posts.length, 0)
  assert.equal(store.history().length, 0)
})

test('直传接口仅接受本机令牌，拒绝目录逃逸、链接、凭证目录、设备路径和未确认操作', async (t) => {
  const { app, dir, request, commands, port } = fixture(t)
  const root = localRoot(t)
  const up = { localPath: root, confirm: true }
  for (const endpoint of ['upload', 'download']) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/baidu/local/' + endpoint,
      headers: {
        host: '127.0.0.1:' + port,
        'x-easy-geo': 'web',
        'sec-fetch-site': 'same-origin',
      },
      payload: up,
    })
    assert.equal(response.statusCode, 401)
  }
  for (const localPath of [join(dir, 'api-token'), '../上级', '//server/share/data']) {
    await request('baidu/local/upload', { ...up, localPath }, 400)
  }
  await request('baidu/local/upload', { ...up, confirm: false }, 400)
  await request('baidu/local/upload', { ...up, folder: '../上级' }, 400)
  for (const remotePath of ['../a', 'a/../../b', 'NUL.txt', '--help', '/'])
    await request('baidu/local/download', { remotePath, localDir: root, confirm: true }, 400)
  mkdirSync(join(root, '子目录'))
  const empty = join(root, '子目录', '空文件.txt')
  writeFileSync(empty, '')
  assert.match((await request('baidu/local/upload', up, 422)).error, /0 字节.*空文件.txt/)
  assert.deepEqual(commands, [])
  rmSync(empty)
  symlinkSync(dir, join(root, '链接'), 'junction')
  await request('baidu/local/upload', up, 400)
  assert.deepEqual(commands, [])
})

test('跨页查找网盘文件，下载不完整时清除暂存并保留原文件', async (t) => {
  const root = localRoot(t)
  const { request } = fixture(t, {
    invoke: async (args) => {
      if (args[0] === 'ls')
        return args[args.indexOf('--start') + 1] === '0'
          ? Array.from({ length: 100 }, (_, i) => ({
              ...entry,
              server_filename: String(i),
              path: String(i),
            }))
          : [entry]
      assert.equal(args[0], 'download')
      writeFileSync(args[2], png.subarray(1))
      return { code: 0 }
    },
  })
  const down = { remotePath: image.name, localDir: root, confirm: true }
  await request('baidu/local/download', down, 502)
  assert.deepEqual(readdirSync(root), [])
  writeFileSync(join(root, image.name), '保留')
  await request('baidu/local/download', down, 409)
  assert.equal(readFileSync(join(root, image.name), 'utf8'), '保留')
})

const client = { appKey: 'directory-app', secretKey: 'private-client-secret' }
const issued = (n: number, paths: string[] = ['/拍摄/本周', '/拍摄/下周', '/apps/示例']) => ({
  errno: 0,
  access_token: 'private-access-' + n,
  refresh_token: 'private-refresh-' + n,
  expires_in: 3600,
  scope: 'nd_open_read,nd_open_write',
  authorized_paths: paths,
})
const baiduDefault = 'https://pan.baidu.com/union/oauth/authSuccess'
function finish(s: ReturnType<typeof fixture>, address: string) {
  return s.app.inject({
    method: 'POST',
    url: '/api/baidu/oauth/finish',
    headers: {
      host: '127.0.0.1:' + s.port,
      authorization: 'Bearer ' + readFileSync(join(s.dir, 'api-token'), 'utf8').trim(),
    },
    payload: { confirm: true, address },
  })
}
function completedUrl(start: string, code = 'private-code') {
  const u = new URL(start)
  assert.equal(u.searchParams.has('redirect_uri'), false)
  const dest = new URL(baiduDefault)
  dest.searchParams.set('code', code)
  dest.searchParams.set('state', u.searchParams.get('state')!)
  return dest.href
}
async function loginDirectory(s: ReturnType<typeof fixture>) {
  const start = await s.request('baidu/oauth', { client, confirm: true })
  const url = new URL(start.url)
  assert.equal(url.origin + url.pathname, 'https://pan.baidu.com/union/oauth/authorize')
  assert.equal(url.searchParams.get('show_dir'), '1')
  assert.equal(url.searchParams.has('redirect_uri'), false)
  assert.equal(url.searchParams.get('client_id'), client.appKey)
  assert.ok(!url.href.includes(client.secretKey))
  const state = url.searchParams.get('state')!
  assert.match(state, /^[0-9a-f]{64}$/)
  const callback = (value = state) => finish(s, baiduDefault + '?code=private-code&state=' + value)
  assert.equal((await callback('wrong')).statusCode, 403)
  return callback
}

test('直传沿用用户授权目录，验证授权编号且不回退到 bdpan', async (t) => {
  const root = localRoot(t)
  const localPath = join(root, '数据.bin')
  const bytes = Buffer.from([1, 0, 3])
  writeFileSync(localPath, bytes)
  const path = '/拍摄/本周/数据.bin'
  let saved = false
  const s = fixture(t, {
    request: async (input, init) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith('/code2token')) return Response.json(issued(1))
      if (url.hostname === 'd.pcs.baidu.com' && url.pathname === '/download') return new Response(bytes)
      switch (url.searchParams.get('method')) {
        case 'list':
          assert.equal(url.searchParams.get('dir'), '/拍摄/本周')
          return Response.json({
            errno: 0,
            list: saved ? [{ fs_id: '1024', path, isdir: 0, server_filename: '数据.bin', size: 3 }] : [],
          })
        case 'upload':
          assert.equal(url.searchParams.get('path'), path)
          assert.deepEqual(
            Buffer.from(await ((init?.body as FormData).get('file') as File).arrayBuffer()),
            bytes,
          )
          saved = true
          return Response.json({ path, size: 3 })
        case 'filemetas':
          return Response.json({
            errno: 0,
            list: [{ fs_id: '1024', path, size: 3, dlink: 'https://d.pcs.baidu.com/download' }],
          })
        default:
          throw Error('unexpected request')
      }
    },
  })
  const finishLogin = await loginDirectory(s)
  assert.equal((await finishLogin()).statusCode, 200)
  const grantId = (await s.request('baidu/oauth')).id
  const payload = { localPath, folder: '/拍摄/本周', target: 'oauth', grantId, confirm: true }
  await s.request('baidu/local/upload', { ...payload, grantId: randomUUID() }, 409)
  await s.request('baidu/local/upload', { ...payload, folder: '/其他' }, 403)
  assert.equal(saved, false)
  const uploaded = await s.request('baidu/local/upload', payload)
  assert.equal(uploaded.remotePath, '拍摄/本周/数据.bin')
  const downloaded = await s.request('baidu/local/download', {
    remotePath: path,
    localDir: join(root, '下载'),
    target: 'oauth',
    grantId,
    confirm: true,
  })
  assert.deepEqual(readFileSync(downloaded.localPath), bytes)
  assert.deepEqual(s.commands, [])
})

test('目录授权只使用一次回调，按授权子树导航和写入，隔离旧账号及分享链接', async (t) => {
  let exchanges = 0
  const paths: string[] = []
  const s = fixture(t, {
    request: async (input, init) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith('/code2token')) {
        exchanges++
        assert.equal(init?.method, 'POST')
        assert.equal(init?.redirect, 'error')
        const body = JSON.parse(String(init?.body))
        assert.equal(body.client_secret, client.secretKey)
        assert.equal(body.code, 'private-code')
        assert.equal(body.redirect_uri, baiduDefault)
        return Response.json(issued(1))
      }
      assert.equal(url.searchParams.get('access_token'), 'private-access-1')
      const params = init?.body instanceof URLSearchParams ? init.body : url.searchParams
      const path = params.get('dir') ?? params.get('path')!
      paths.push(path)
      switch (url.searchParams.get('method')) {
        case 'list':
          return Response.json({ errno: 0, data: { errno: 0, list: [{ path: path + '/封面' }] } })
        case 'create':
          return Response.json({ errno: 0, path, isdir: 1 })
        case 'upload':
          assert.deepEqual(
            Buffer.from(await ((init?.body as FormData).get('file') as File).arrayBuffer()),
            png,
          )
          return Response.json({ path, size: png.length })
        default:
          throw Error('unexpected Baidu request')
      }
    },
  })
  const { request, dir, commands } = s
  const callback = await loginDirectory(s)
  assert.equal((await callback()).statusCode, 200)
  assert.equal((await callback()).statusCode, 403)
  assert.equal(exchanges, 1)
  const status = await request('baidu/oauth')
  assert.deepEqual(status.paths, issued(1).authorized_paths)
  assert.equal(status.connected, true)
  assert.doesNotMatch(JSON.stringify(status), /private-/)
  assert.doesNotMatch(readFileSync(join(dir, 'baidu-directory.sealed'), 'utf8'), /private-|拍摄/)
  const list = (path: string, code = 200) =>
    request('baidu/list', { source: 'oauth', path, foldersOnly: true }, code)
  assert.deepEqual(
    (await list('')).items.map((f: { path: string }) => f.path),
    ['/拍摄', '/apps'],
  )
  assert.equal((await list('/拍摄')).virtual, true)
  await list('/拍摄/本周末', 403)
  await list('/未授权', 403)
  await list('/拍摄/本周/../私人', 400)
  await list('/拍摄/本周/%2F私人', 400)
  await request('baidu/import', { source: 'oauth', path: '/拍摄', ...chosen }, 403)
  const write = { target: 'oauth', folder: '拍摄', confirm: true }
  await request('baidu/mkdir', { ...write, name: '本周' }, 403)
  assert.deepEqual(commands, [])
  const m = await request('baidu/import', { source: 'drive', ...chosen }, 201)
  await request('baidu/upload', { ...write, id: m.id }, 403)
  assert.deepEqual(paths, [])
  assert.equal((await list('/拍摄/本周')).items[0].path, '/拍摄/本周/封面')
  await request('baidu/mkdir', { ...write, folder: '拍摄/本周', name: '新建' })
  await request('baidu/upload', { ...write, id: m.id, folder: '拍摄/下周' })
  assert.deepEqual(paths, ['/拍摄/本周', '/拍摄/本周/新建', '/拍摄/下周/' + image.name])
  // A tab with auto-backup enabled must never write under a later login, even for the same path.
  assert.equal((await (await loginDirectory(s))()).statusCode, 200)
  assert.notEqual((await request('baidu/oauth')).id, status.id)
  await request('baidu/upload', { ...write, id: m.id, folder: '拍摄/下周', grantId: status.id }, 409)
  await request('baidu/list', { source: 'oauth', path: '/拍摄/本周', grantId: status.id }, 409)
  assert.equal(paths.length, 3)
  assert.equal((await request('baidu/list', share)).items[0].name, image.name)
})

test('全盘授权并发续期只换一次，重启后使用新凭证，失效时停止访问', async (t) => {
  let time = Date.now()
  let count = 0
  let stale = false
  const opts: BaiduOptions = {
    now: () => time,
    request: async (input, init) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith('/code2token')) return Response.json(issued(1, ['/']))
      if (url.pathname.endsWith('/refreshtoken')) {
        const body = JSON.parse(String(init?.body))
        count++
        assert.deepEqual(body, {
          client_id: client.appKey,
          client_secret: client.secretKey,
          refresh_token: 'private-refresh-' + count,
        })
        if (count === 3)
          return Response.json({ errno: 20037, errmsg: 'private-refresh-' + count }, { status: 401 })
        stale = false
        return Response.json(issued(count + 1, ['/']))
      }
      assert.equal(url.searchParams.get('dir'), '/')
      if (stale) return Response.json({ errno: 20040 }, { status: 401 })
      assert.equal(url.searchParams.get('access_token'), 'private-access-' + (count + 1))
      return Response.json({ errno: 0, list: [] })
    },
  }
  const s = fixture(t, opts)
  assert.equal((await (await loginDirectory(s))()).statusCode, 200)
  const list = () => s.request('baidu/list', { source: 'oauth' })
  await list()
  assert.equal(count, 0)
  time += 3000000
  await Promise.all([list(), list(), list()])
  assert.equal(count, 1)
  await s.app.close()
  const next = server(s.dir, s.port, undefined, undefined, undefined, opts)
  const headers = {
    host: '127.0.0.1:' + s.port,
    authorization: 'Bearer ' + readFileSync(join(s.dir, 'api-token'), 'utf8').trim(),
  }
  const root = () =>
    next.app.inject({ url: '/api/baidu/list', method: 'POST', payload: { source: 'oauth' }, headers })
  try {
    assert.equal((await root()).statusCode, 200)
    stale = true
    assert.equal((await root()).statusCode, 200)
    assert.equal(count, 2)
    time += 4000000
    const failed = await root()
    assert.equal(failed.statusCode, 401)
    assert.doesNotMatch(failed.body, /private-/)
    assert.equal((await root()).statusCode, 401)
    assert.equal(count, 3)
    const out = await next.app.inject({ url: '/api/baidu/oauth', method: 'DELETE', headers })
    assert.equal(out.statusCode, 200)
    assert.ok(!existsSync(join(s.dir, 'baidu-directory.sealed')))
    assert.equal((await root()).statusCode, 409)
  } finally {
    await next.app.close()
  }
})

test('刷新后可继续百度登录，过期后重新签发链接，授权前不落盘', async (t) => {
  let time = Date.now()
  const s = fixture(t, { now: () => time, request: async () => Response.json(issued(1)) })
  const issue = (params: object = {}) => s.request('baidu/oauth', { confirm: true, ...params })
  const first = await issue({ client })
  const same = await issue({ resume: true })
  assert.equal(same.url, first.url)
  assert.equal((await issue()).url, first.url)
  const waiting = await s.request('baidu/oauth')
  assert.equal(waiting.attemptId, first.attemptId)
  assert.equal(waiting.pendingUntil, time + 600000)
  assert.equal(waiting.temporaryClient, true)
  assert.ok(!JSON.stringify(waiting).includes(client.secretKey))
  assert.ok(!JSON.stringify(waiting).includes(new URL(first.url).searchParams.get('state')!))
  time += 600001
  assert.equal((await s.request('baidu/oauth')).pending, false)
  const next = await issue()
  assert.notEqual(next.url, first.url)
  assert.notEqual(next.attemptId, first.attemptId)
  assert.equal(new URL(next.url).searchParams.get('client_id'), client.appKey)
  assert.ok(!existsSync(join(s.dir, 'baidu-directory.sealed')))
  await s.request('baidu/oauth/cancel', { confirm: true })
  const headers = {
    host: '127.0.0.1:' + s.port,
    authorization: 'Bearer ' + readFileSync(join(s.dir, 'api-token'), 'utf8').trim(),
  }
  assert.equal(
    (await s.app.inject({ method: 'DELETE', url: '/api/baidu/oauth', headers })).statusCode,
    200,
  )
  assert.equal((await s.request('baidu/oauth')).configured, false)
})

test('百度默认回调只接受登录对应的安全地址，换码失败可重试', async (t) => {
  let exchanges = 0
  const s = fixture(t, {
    request: async (_, opts) => {
      const value = JSON.parse(String(opts?.body))
      assert.equal(value.redirect_uri, baiduDefault)
      return Response.json(++exchanges === 1 ? { errno: 20030 } : issued(1))
    },
  })
  const start = () => s.request('baidu/oauth', { client, confirm: true })
  const old = await start()
  await s.request('baidu/oauth/cancel', { confirm: true })
  const current = await start()
  const good = completedUrl(current.url)
  for (const address of [
    completedUrl(old.url),
    good.replace('pan.baidu.com', 'pan.baidu.com.invalid'),
    good.replace('https:', 'http:'),
    good.replace('pan.baidu.com', '127.0.0.1'),
    good.replace('authSuccess', 'authorize'),
    good + '&state=wrong',
    good + '&code=private-other',
    good + '#fragment',
  ]) {
    const res = await finish(s, address)
    assert.equal(res.statusCode, 403)
    assert.doesNotMatch(res.body, /private-|state=/)
    assert.equal((await s.request('baidu/oauth')).attemptId, current.attemptId)
  }
  assert.equal(exchanges, 0)
  const failed = await finish(s, good)
  assert.equal(failed.statusCode, 400)
  assert.match(failed.body, /20030/)
  assert.doesNotMatch(failed.body, /private-|state=/)
  assert.equal((await s.request('baidu/oauth')).pending, false)
  assert.equal((await finish(s, completedUrl((await start()).url))).statusCode, 200)
  assert.equal((await s.request('baidu/oauth')).connected, true)
})

test('默认回调原样使用百度返回的 HTTPS 地址，拒绝混入不同的登录标识', async (t) => {
  const expected = 'https://openapi.baidu.com/oauth/2.0/login_success'
  const s = fixture(t, {
    request: async (_, opts) => {
      assert.equal(JSON.parse(String(opts?.body)).redirect_uri, expected)
      return Response.json(issued(1))
    },
  })
  const attempt = await s.request('baidu/oauth', { confirm: true, client })
  const address = completedUrl(attempt.url).replace(baiduDefault, expected)
  const state = new URL(attempt.url).searchParams.get('state')
  assert.match(baiduConsentMessage(10201), /文件夹/)
  assert.match(baiduConsentMessage(20030), /回调地址/)
  assert.doesNotMatch(baiduConsentMessage('private-error'), /private/)
  assert.equal((await finish(s, address + '&state=bad')).statusCode, 403)
  assert.equal((await finish(s, address + '&state=' + state)).statusCode, 200)
  assert.equal((await finish(s, address)).statusCode, 403)
})

test('取消和超时的回调失效，未返回范围时授权失败，保留原连接', async (t) => {
  let time = Date.now()
  let count = 0
  const s = fixture(t, {
    now: () => time,
    request: async () => Response.json(issued(++count, count === 1 ? ['/相册'] : [])),
  })
  const first = await loginDirectory(s)
  assert.equal((await first()).statusCode, 200)
  const later = await loginDirectory(s)
  time += 600001
  assert.equal((await later()).statusCode, 403)
  const cancel = await loginDirectory(s)
  await s.request('baidu/oauth/cancel', { confirm: true })
  assert.equal((await cancel()).statusCode, 403)
  const failed = await loginDirectory(s)
  assert.equal((await failed()).statusCode, 502)
  assert.equal(count, 2)
  assert.deepEqual((await s.request('baidu/oauth')).paths, ['/相册'])
})

test('独立授权窗口从百度 HTTPS 返回页接收结果，不访问本机回调或显示授权码', async (t) => {
  const browser = await launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  t.mock.method(browser, 'newPage', async () => page)
  let submitted = false
  await page.route('**/*', async (route) => {
    const u = new URL(route.request().url())
    if (u.origin === 'https://pan.baidu.com' && u.pathname === '/union/oauth/authorize') {
      assert.equal(u.searchParams.has('redirect_uri'), false)
      submitted = true
      return route.fulfill({ status: 302, headers: { location: completedUrl(u.href) } })
    }
    if (u.origin + u.pathname === baiduDefault)
      return route.fulfill({ contentType: 'text/html', body: '<h1>授权成功</h1>' })
    return route.abort()
  })
  const s = fixture(t, {
    openConsent: (url, signal, notice) => directoryWindow(url, signal, notice, async () => browser),
    request: async (_, opts) => {
      const body = JSON.parse(String(opts?.body))
      assert.equal(body.code, 'private-code')
      assert.equal(body.redirect_uri, baiduDefault)
      return Response.json(issued(1, ['/素材']))
    },
  })
  const start = await s.request('baidu/oauth', { client, confirm: true, desktop: true })
  assert.equal(start.url, undefined)
  for (let i = 0; i < 150; i++) {
    const result = await s.request('baidu/oauth')
    assert.doesNotMatch(JSON.stringify(result), /private-|[?&]code=/)
    if (!result.pending) break
    await new Promise((r) => setTimeout(r, 80))
  }
  assert.equal(submitted, true)
  const result = await s.request('baidu/oauth')
  assert.equal(result.callbackMode, 'baidu-default')
  assert.equal(result.connected, true)
  assert.equal(result.saved, true)
  assert.equal(result.windowOpen, false)
  assert.deepEqual(result.paths, ['/素材'])
})

test('使用百度默认回调，关闭独立窗口后可继续登录并自动显示目录', async (t) => {
  let opened = 0
  let previous = ''
  const s = fixture(
    t,
    {
      request: async () => Response.json(issued(1, ['/素材'])),
      openConsent: async (url, _signal, notice) => {
        if (++opened === 1) {
          previous = url
          notice(baiduConsentMessage(20030))
          throw new Error('closed')
        }
        assert.equal(url, previous)
        return completedUrl(url)
      },
    },
    17768,
  )
  const base = await s.app.listen({ host: '127.0.0.1', port: s.port })
  const browser = await launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(11000)
  await s.request('baidu/oauth', { client, confirm: true, desktop: true })
  await page.goto(base + '/#accounts/baidu')
  await page.getByText(/授权尚未完成，可从这里继续/).waitFor()
  assert.equal(await page.getByRole('button', { name: '复制回调地址' }).count(), 0)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.getByRole('button', { name: '继续百度授权' }).click()
  await page.getByRole('heading', { name: '已授权 1 个目录', exact: true }).waitFor()
  await page.getByText('素材', { exact: true }).waitFor()
  assert.equal(opened, 2)
  assert.equal((await s.request('baidu/oauth')).connected, true)
})

test('平台账号通过目录授权登录，按目录下载选中图片并预检多个平台', async (t) => {
  const downloads: string[] = []
  const s = fixture(
    t,
    {
      openConsent: async (url) => completedUrl(url),
      invoke: async ([op]) => {
        assert.equal(op, 'whoami')
        return { authenticated: false }
      },
      request: async (input) => {
        const url = new URL(String(input))
        if (url.pathname.endsWith('/code2token')) return Response.json(issued(1, ['/我的视频/海报']))
        assert.equal(url.searchParams.get('access_token'), 'private-access-1')
        const file = {
          path: '/我的视频/海报/' + image.name,
          fs_id: image.key,
          size: png.length,
          server_filename: encodeURIComponent(image.name),
          isdir: 0,
        }
        if (url.searchParams.get('method') === 'list') {
          assert.equal(url.searchParams.get('dir'), '/我的视频/海报')
          return Response.json({ errno: 0, list: [file] })
        }
        if (url.searchParams.get('method') === 'filemetas')
          return Response.json({ errno: 0, list: [{ ...file, dlink: 'https://d.pcs.baidu.com/asset' }] })
        assert.equal(url.hostname, 'd.pcs.baidu.com')
        downloads.push(url.pathname)
        return new Response(png)
      },
    },
    17756,
  )
  const { app, port, store } = s
  for (const id of ['xiaohongshu', 'weibo'] as const) store.setAccount(id, 'connected', '', id)
  const base = await app.listen({ host: '127.0.0.1', port })
  const browser = await launch()
  t.after(() => browser.close())
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } })
  p.setDefaultTimeout(9500)
  const click = (name: string) => p.getByRole('button', { name, exact: true }).click()
  await p.goto(base + '/#accounts')
  await click('授权网盘目录')
  await p.getByLabel('AppKey').fill(client.appKey)
  await p.getByLabel('SecretKey').fill(client.secretKey)
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  if (process.env.EASY_GEO_SCREEN_DIR)
    await p.screenshot({ path: join(process.env.EASY_GEO_SCREEN_DIR, 'directory-login.png') })
  await click('登录百度并选择目录')
  await p.getByText('已授权 1 个目录').waitFor()
  await p.getByText('我的视频', { exact: true }).click()
  await p.getByText('海报', { exact: true }).click()
  await p.getByText(image.name, { exact: true }).waitFor()
  await click('视频')
  await p.getByText('本页没有匹配的文件').waitFor()
  await click('图片')
  await click('选取本目录图片')
  await p.getByText(/已选 1 个 ·/).waitFor()
  if (process.env.EASY_GEO_SCREEN_DIR)
    await p.screenshot({ path: join(process.env.EASY_GEO_SCREEN_DIR, 'directory-selected.png') })
  await click('下载并分发（1）')
  const group = p.getByRole('group', { name: '图文发布平台' })
  for (const name of ['小红书', '微博']) await group.getByRole('button', { name, exact: true }).click()
  await p.getByLabel('正文', { exact: true }).fill('目录授权预检')
  await click('预检并核对（2）')
  await p.getByText(/预检通过，请核对后提交/).waitFor()
  assert.deepEqual(downloads, ['/asset'])
  assert.deepEqual(store.history(), [])
  assert.equal(s.posts.length, 0)
})

test('目录授权下选取上传位置，切换授权后旧窗口的自动备份不会写入新账号', async (t) => {
  const uploads: string[] = []
  const s = fixture(
    t,
    {
      request: async (input) => {
        const url = new URL(String(input))
        if (url.pathname.endsWith('/code2token')) return Response.json(issued(1, ['/案例/第一期']))
        if (url.searchParams.get('method') === 'list') {
          assert.equal(url.searchParams.get('dir'), '/案例/第一期')
          return Response.json({ errno: 0, list: [] })
        }
        assert.equal(url.searchParams.get('method'), 'upload')
        const path = url.searchParams.get('path')!
        uploads.push(path)
        return Response.json({ path, size: png.length })
      },
    },
    17757,
  )
  assert.equal((await (await loginDirectory(s))()).statusCode, 200)
  const base = await s.app.listen({ host: '127.0.0.1', port: s.port })
  const browser = await launch()
  t.after(() => browser.close())
  const p = await browser.newPage({ viewport: { width: 1366, height: 900 } })
  p.setDefaultTimeout(10000)
  const click = (name: string) => p.getByRole('button', { name, exact: true }).click()
  await p.goto(base)
  await click('图文')
  await click('百度网盘')
  await p.getByText('已授权 1 个目录').waitFor()
  await click('备份到网盘')
  await click('选择文件夹')
  await p.getByText('案例', { exact: true }).click()
  assert.ok(await p.getByRole('button', { name: '选择此文件夹' }).isDisabled())
  await p.getByText('第一期', { exact: true }).click()
  await click('选择此文件夹')
  await p.getByText('授权网盘/案例/第一期', { exact: true }).waitFor()
  await p.getByRole('checkbox', { name: /自动备份/ }).check()
  await click('关闭')
  const add = (name: string) =>
    p
      .locator('#compose-content input[type=file][multiple]')
      .last()
      .setInputFiles({ name, mimeType: 'image/png', buffer: png })
  await add('原账号.png')
  await p.getByText(/已备份到百度网盘/).waitFor()
  assert.equal((await (await loginDirectory(s))()).statusCode, 200)
  await add('新账号.png')
  await p.getByText(/自动备份已暂停/).waitFor()
  assert.deepEqual(uploads, ['/案例/第一期/原账号.png'])
  assert.ok(!s.commands.some((cmd) => cmd[0] === 'upload'))
})

test('百度网盘导入只保存本机素材，确认后两站共用一份下载，备份只接收已入库的 ID', async (t) => {
  const { store, request, commands, posts, queue, dir } = fixture(t)
  assert.deepEqual(await request('baidu'), { downloadProgress: true, connected: true, open: false })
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

test('bdpan 3.9 的目录占位行只可用于导航，空目录自身不显示为子项目', async (t) => {
  const self = {
    fs_id: '123',
    fsid: '123',
    server_filename: '样片',
    path: '/apps/bdpan/样片',
    size: 0,
    isdir: true,
  }
  const placeholder = {
    fs_id: '0',
    fsid: '0',
    server_filename: '',
    path: self.path,
    size: 0,
    isdir: false,
  }
  let rows: unknown[] = [placeholder]
  const { request } = fixture(t, {
    invoke: async (args) => {
      assert.equal(args[0], 'ls')
      return rows
    },
  })
  const picker = { source: 'drive', foldersOnly: true }
  assert.deepEqual((await request('baidu/list', picker)).items, [
    { name: '样片', path: '样片', dir: true, key: 'folder:样片', size: 0 },
  ])
  await request('baidu/list', { source: 'drive' }, 502)
  rows = [self]
  for (const foldersOnly of [false, true])
    assert.deepEqual(await request('baidu/list', { source: 'drive', path: '样片', foldersOnly }), {
      items: [],
      more: false,
    })
  rows = [{ ...placeholder, path: self.path + '/样片' }]
  assert.equal((await request('baidu/list', { ...picker, path: '样片' })).items[0].path, '样片/样片')
  for (const path of [
    '/apps/bdpan/别处/文件夹',
    '/apps/bdpan/样片/..',
    '/apps/bdpan/样片/子项/下级',
    '/apps/bdpan/样片/%2e%2e',
    '/apps/else/样片/文件夹',
  ]) {
    rows = [{ ...placeholder, path }]
    await request('baidu/list', { ...picker, path: '样片' }, 502)
  }
  rows = [{ ...self, path: self.path + '/样片', fsid: '456' }]
  assert.equal((await request('baidu/list', { ...picker, path: '样片' })).items[0].key, '456')
})

test('上传和建目录仅接受应用内相对目录，分享转存落在所选文件夹', async (t) => {
  const { request, commands } = fixture(t)
  for (const folder of [
    '..',
    '/root',
    '素材/../其他',
    '--config-path',
    'C:\\Temp',
    'a//b',
    '%2e%2e/a',
    'a/%252f',
    'a/',
  ]) {
    await request('baidu/upload', { id: randomUUID(), folder, confirm: true }, 400)
    await request('baidu/mkdir', { folder, name: '成品', confirm: true }, 400)
  }
  for (const name of ['', '.', '..', 'a/b', 'a\\b', '--config-path', 'a%2Fb']) {
    await request('baidu/mkdir', { folder: '', name, confirm: true }, 400)
  }
  await request('baidu/mkdir', { folder: '', name: '素材', confirm: false }, 400)
  assert.equal(commands.length, 0)
  assert.deepEqual(await request('baidu/mkdir', { folder: '成品', name: '第一集', confirm: true }), {
    path: '成品/第一集',
  })
  assert.deepEqual(commands.at(-1), ['mkdir', '成品/第一集'])
  await request('baidu/import', { ...share, ...chosen, folder: '成品/第一集' }, 201)
  const cmd = commands.find((c) => c[1] === 'select')!
  assert.match(cmd.at(-1)!, /^成品\/第一集\/EasyGEO-/)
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

test('其他授权目录验证令牌、选择可写文件夹、单文件上传，失败不回退到默认账号', async (t) => {
  const secret = 'test-granted-scope'
  let deny = false
  const { request, commands } = fixture(t, {
    request: async (input, init) => {
      const url = new URL(String(input))
      assert.equal(url.searchParams.get('access_token'), secret)
      assert.equal(init?.redirect, 'error')
      const method = url.searchParams.get('method')
      if (method === 'list') {
        assert.equal(url.searchParams.get('dir'), '/')
        return Response.json({
          errno: 0,
          list: [{ fs_id: 123, server_filename: '成品', isdir: 1, size: 0 }],
        })
      }
      if (method === 'create') {
        const fields = init!.body as URLSearchParams
        assert.equal(fields.get('path'), '/成品/封面')
        assert.equal(fields.get('isdir'), '1')
        return Response.json({ errno: 0, path: '/成品/封面', isdir: 1 })
      }
      assert.equal(url.hostname, 'd.pcs.baidu.com')
      assert.equal(url.searchParams.get('ondup'), 'newcopy')
      assert.equal(url.searchParams.get('path'), '/成品/封面/' + image.name)
      assert.equal(((init!.body as FormData).get('file') as Blob).size, png.length)
      return Response.json(
        deny ? { error_code: 31024 } : { fs_id: 23, path: '/成品/封面/' + image.name, size: png.length },
      )
    },
  })
  const media = await request('baidu/import', { source: 'drive', ...chosen }, 201)
  const payload = { id: media.id, target: 'open', folder: '成品/封面', confirm: true }
  await request('baidu/upload', payload, 409)
  await request('baidu/open', { token: secret, confirm: false }, 400)
  assert.deepEqual(await request('baidu/open', { token: secret, confirm: true }), { open: true })
  assert.deepEqual(await request('baidu'), {
    downloadProgress: true,
    connected: true,
    open: true,
    temporary: true,
  })
  const dirs = await request('baidu/list', { source: 'open', foldersOnly: true })
  assert.equal(dirs.items[0].path, '/成品')
  await request('baidu/mkdir', { target: 'open', folder: '成品', name: '封面', confirm: true })
  assert.equal((await request('baidu/upload', payload)).name, image.name)
  deny = true
  assert.doesNotMatch(JSON.stringify(await request('baidu/upload', payload, 502)), /test-granted-scope/)
  assert.equal(
    commands.some((c) => c[0] === 'upload'),
    false,
  )
})

test('开放平台按用户选择加密保存，服务重启可用，断开后移除本机授权', async (t) => {
  const secret = 'offline-restart-test-token'
  const opts: BaiduOptions = {
    token: '',
    invoke: async () => ({ authenticated: true, has_valid_token: true }),
    request: async (input) => {
      const url = new URL(String(input))
      assert.equal(url.searchParams.get('access_token'), secret)
      return Response.json({ errno: 0, list: [] })
    },
  }
  const { dir, request, app, port } = fixture(t, opts)
  const file = join(dir, 'baidu-open.sealed')
  await request('baidu/open', { token: secret, remember: true, confirm: true })
  assert.ok(!readFileSync(file, 'utf8').includes(secret))
  await app.close()
  const headers = {
    host: '127.0.0.1:' + port,
    authorization: 'Bearer ' + readFileSync(join(dir, 'api-token'), 'utf8').trim(),
  }
  const next = server(dir, port, undefined, undefined, undefined, opts)
  try {
    const status = async () =>
      (await next.app.inject({ method: 'GET', url: '/api/baidu', headers })).json()
    assert.deepEqual(await status(), {
      downloadProgress: true,
      connected: true,
      open: true,
      remembered: true,
    })
    const listed = await next.app.inject({
      method: 'POST',
      url: '/api/baidu/list',
      headers,
      payload: { source: 'open' },
    })
    assert.equal(listed.statusCode, 200)
    const out = await next.app.inject({ method: 'DELETE', url: '/api/baidu/open', headers })
    assert.equal(out.statusCode, 200)
    assert.equal(existsSync(file), false)
    assert.deepEqual(await status(), { downloadProgress: true, connected: true, open: false })
  } finally {
    await next.app.close()
  }
})

test('开放平台分片上传保留目标目录，校验分片并使用云端返回的校验值', async (t) => {
  const { dir } = fixture(t)
  const file = join(dir, 'video.mp4')
  const bytes = 4 * 1024 ** 2 + 31
  writeFileSync(file, Buffer.alloc(bytes, 3))
  const path = '/视频/样片.mp4'
  const sent: number[] = []
  const writer = openWriter('test-token', async (input, init) => {
    const url = new URL(String(input))
    const fields = init!.body as URLSearchParams
    if (url.searchParams.get('method') === 'upload') {
      assert.equal(url.searchParams.get('path'), path)
      const index = Number(url.searchParams.get('partseq'))
      sent.push(((init!.body as FormData).get('file') as Blob).size)
      return Response.json({ md5: 'cloud-' + index })
    }
    assert.equal(fields.get('path'), path)
    assert.equal(fields.get('rtype'), '1')
    if (url.searchParams.get('method') === 'precreate')
      return Response.json({ errno: 0, uploadid: 'session', block_list: [0, 1] })
    assert.deepEqual(JSON.parse(fields.get('block_list')!), ['cloud-0', 'cloud-1'])
    return Response.json({ errno: 0, path, size: bytes })
  })
  assert.equal((await writer.upload(file, path, bytes)).name, '样片.mp4')
  assert.deepEqual(sent, [4 * 1024 ** 2, 31])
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
  assert.deepEqual(await request('baidu'), { downloadProgress: true, connected: false, open: false })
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
  assert.deepEqual(await request('baidu'), {
    downloadProgress: true,
    connected: true,
    open: false,
    username,
  })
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

test('平台账号浏览并下载到素材库，新建二级目录后本地上传和自动备份使用同一目标', async (t) => {
  const written: string[] = []
  const created: string[] = []
  const { app, port, store } = fixture(
    t,
    {
      invoke: async ([op, first, second, ...rest]) => {
        if (op === 'whoami') return { authenticated: true, has_valid_token: true, username: '素材账号' }
        if (op === 'ls') {
          const path = first.startsWith('--') ? '' : first
          const folders = [first, second, ...rest].includes('--folder')
          if (!path)
            return [
              {
                fsid: '55',
                isdir: true,
                server_filename: '我的作品',
                size: 0,
                path: '/apps/bdpan/我的作品',
              },
            ]
          if (path === '我的作品' && !folders)
            return [{ ...entry, path: '/apps/bdpan/我的作品/' + image.name }]
          return []
        }
        if (op === 'download') {
          assert.equal(first, '我的作品/' + image.name)
          writeFileSync(second, png)
          return { code: 0 }
        }
        if (op === 'mkdir') {
          created.push(first)
          return { status: 'ok' }
        }
        assert.equal(op, 'upload')
        written.push(second)
        return { code: 0, data: { action: 'created', saved_path: '/apps/bdpan/' + second } }
      },
      request: async (input) => {
        const url = new URL(String(input))
        assert.equal(url.searchParams.get('method'), 'list')
        return Response.json({
          errno: 0,
          list: [{ fs_id: 12, isdir: 1, server_filename: '其他项目', size: 0 }],
        })
      },
    },
    17754,
  )
  const base = await app.listen({ host: '127.0.0.1', port })
  const browser = await launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } })
  page.setDefaultTimeout(7500)
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const card = page.getByRole('region', { name: '百度网盘账号' })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(base + '/#accounts')
  await click('浏览网盘')
  await page.getByText('我的作品', { exact: true }).click()
  await page.getByText(image.name, { exact: true }).click()
  await click('上一级')
  await page.getByRole('button', { name: '取消选择 ' + image.name, exact: true }).waitFor()
  await page.getByText('我的作品', { exact: true }).click()
  await page.locator('.bd-list button[aria-pressed=true]').waitFor()
  if (process.env.EASY_GEO_SCREEN_DIR)
    await page.screenshot({ path: join(process.env.EASY_GEO_SCREEN_DIR, 'baidu-browse.png') })
  await click('下载到素材库（1）')
  await card.getByRole('button', { name: '上传到网盘' }).click()
  await page.getByText(new RegExp(image.name)).first().waitFor()
  await click('选择文件夹')
  await page.getByText('我的作品', { exact: true }).click()
  await page.getByText('这里没有子文件夹', { exact: false }).waitFor()
  await click('新建文件夹')
  await page.locator('.decision input').fill('封面')
  await click('确认继续')
  await page.getByText('我的应用数据/bdpan/我的作品/封面', { exact: true }).waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  if (process.env.EASY_GEO_SCREEN_DIR)
    await page.screenshot({ path: join(process.env.EASY_GEO_SCREEN_DIR, 'baidu-picker.png') })
  await click('选择此文件夹')
  await page
    .locator('.bd-local input[type=file]')
    .setInputFiles({ name: '选中的图片.png', mimeType: 'image/png', buffer: png })
  await click('确认上传（1）')
  await page
    .locator('.decision')
    .getByText(/我的作品\/封面/)
    .waitFor()
  await click('取消')
  assert.equal(written.length, 0)
  await page
    .locator('.bd-local input[type=file]')
    .setInputFiles({ name: '另一张.png', mimeType: 'image/png', buffer: png })
  let release!: () => void
  const second = new Promise<void>((resolve) => {
    release = resolve
  })
  let uploads = 0
  await page.route('**/api/baidu/upload', async (route) => {
    if (++uploads === 2) await second
    await route.continue()
  })
  await click('确认上传（2）')
  await click('确认继续')
  try {
    await page.getByText(/正在上传 2\/2/).waitFor()
    await page.getByText(/已上传 1\/2，还有 1 个待完成/).waitFor()
    assert.equal(await page.getByText(/已上传到 .*封面/).count(), 0)
  } finally {
    release()
  }
  await page.getByText(/已上传到 .*封面，共 2 个文件/).waitFor()
  assert.deepEqual(created, ['我的作品/封面'])
  assert.deepEqual(written, ['我的作品/封面/选中的图片.png', '我的作品/封面/另一张.png'])
  await click('关闭')
  await click('内容发布')
  await click('图文')
  await click('百度网盘')
  await click('备份到网盘')
  await page.getByText('我的应用数据/bdpan/我的作品/封面', { exact: true }).waitFor()
  await page.getByRole('checkbox', { name: /自动备份/ }).check()
  await click('关闭')
  await page
    .locator('#compose-content input[type=file][multiple]')
    .last()
    .setInputFiles({ name: '新图.png', mimeType: 'image/png', buffer: png })
  await page.getByText(/已备份到百度网盘/).waitFor()
  assert.equal(written[2], '我的作品/封面/新图.png')
  await click('百度网盘')
  await page.getByText('我的作品', { exact: true }).click()
  await page.getByText(image.name, { exact: true }).waitFor()
  await click('上传到此目录')
  await page.getByText('我的应用数据/bdpan/我的作品', { exact: true }).waitFor()
  assert.ok(!(await page.getByRole('checkbox', { name: /自动备份/ }).isChecked()))
  await click('其他授权目录')
  await page.getByLabel('开放平台 Access Token').fill('test-temporary-only')
  await click('连接并浏览')
  await page.getByText('其他项目', { exact: true }).waitFor()
  await click('断开其他授权目录')
  await click('确认继续')
  await page.getByLabel('开放平台 Access Token').waitFor()
  assert.equal(store.history().length, 0)
  assert.deepEqual(errors, [])
})

test('网盘下载进度只返回本次临时文件字节数，成功和失败都会清除记录', async (t) => {
  const downloadId = randomUUID()
  const payload = { ...chosen, source: 'drive', downloadId }
  const path = 'baidu/progress/' + downloadId
  let complete = true
  const { request } = fixture(t, {
    invoke: async ([op, , local]): Promise<unknown> => {
      if (op === 'ls') return [entry]
      assert.equal(op, 'download')
      writeFileSync(local + '.part', png.subarray(0, 1234))
      assert.deepEqual(await request(path), { bytes: 1234 })
      assert.deepEqual(await request('baidu/progress/' + randomUUID()), { bytes: null })
      await request('baidu/import', payload, 409)
      if (complete) writeFileSync(local, png)
      return { code: complete ? 0 : 1 }
    },
  })
  await request('baidu/import', payload, 201)
  assert.deepEqual(await request(path), { bytes: null })
  complete = false
  await request('baidu/import', payload, 502)
  assert.deepEqual(await request(path), { bytes: null })
})

test('直接填写网盘路径时仅去除完整授权根目录，拒绝目录穿越和本地路径', () => {
  assert.equal(folderInput('/我的应用数据/bdpan/作品/本周/', 'drive'), '作品/本周')
  assert.equal(folderInput('/apps/bdpan/作品', 'drive'), '作品')
  assert.equal(folderInput('作品\\本周', 'drive'), '作品/本周')
  assert.equal(folderInput('我的应用数据/bdpan2', 'drive'), '我的应用数据/bdpan2')
  assert.equal(folderInput('/apps/bdpan/作品', 'open'), 'apps/bdpan/作品')
  assert.equal(folderInput('/', 'open'), '')
  for (const path of ['../作品', '/a/../b', 'C:\\目录', '%2E%2E/b', '-f', '图//片'])
    assert.throws(() => folderInput(path, 'drive'), /有效的网盘目录/)
})

test('指定网盘目录跨页选择视频和图片，下载后核对多平台分发，重试跳过已入队稿件', async (t) => {
  const video = Buffer.from('000000186674797069736f6d00000200', 'hex')
  const folder = '成片/本周'
  const downloads: string[] = []
  const row = (name: string, id: number, size: number, dir = false) => ({
    server_filename: name,
    fs_id: id,
    size,
    isdir: dir,
    path: '/apps/bdpan/' + folder + '/' + name,
  })
  const { app, port, store, posts, queue } = fixture(
    t,
    {
      invoke: async ([op, path, dest, offset]) => {
        if (op === 'whoami') return { authenticated: true, has_valid_token: true }
        if (op === 'ls') {
          if (path !== folder) return []
          if (offset === '100') return [row('横版.png', 200, png.length)]
          return [
            row('成片.mp4', 1, video.length),
            row('子目录', 2, 0, true),
            row('超限.mov', 3, 3 * 1024 ** 3),
            ...Array.from({ length: 97 }, (_, i) => row(i + '.txt', i + 4, 23)),
          ]
        }
        assert.equal(op, 'download')
        downloads.push(path)
        writeFileSync(dest, path.endsWith('.mp4') ? video : png)
        return { code: 0 }
      },
    },
    17755,
  )
  for (const id of ['douyin', 'kuaishou', 'xiaohongshu', 'weibo'] as const)
    store.setAccount(id, 'connected', '', id)
  const base = await app.listen({ host: '127.0.0.1', port })
  const browser = await launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(8000)
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(base)
  await click('按目录分发')
  const address = page.getByLabel('网盘目录路径')
  await address.fill('/我的应用数据/bdpan/' + folder)
  await address.press('Enter')
  await page.getByText('成片.mp4', { exact: true }).waitFor()
  await click('上一级')
  await page.locator('.bd-trail b').getByText('成片', { exact: true }).waitFor()
  await address.fill(folder)
  await click('打开目录')
  await page.getByText('成片.mp4', { exact: true }).waitFor()
  await click('选取本目录素材')
  await click('下载并分发（2）')
  await page.getByRole('region', { name: '网盘素材分发' }).waitFor()
  assert.deepEqual(downloads, [folder + '/成片.mp4', folder + '/横版.png'])
  const select = (kind: string, name: string) =>
    page
      .getByRole('group', { name: kind + '发布平台' })
      .getByRole('button', { name, exact: true })
      .click()
  await select('视频', '抖音')
  await select('视频', '快手')
  await select('图文', '微博')
  await select('图文', '小红书')
  const title = page.getByRole('region', { name: '稿件 2' }).getByLabel('标题', { exact: true })
  const longTitle = '图片'.repeat(9) + '🌟封面'
  await title.fill(longTitle)
  await page.getByText('21 / 20 字', { exact: true }).waitFor()
  assert.equal(await title.inputValue(), longTitle)
  await click('保留前 20 字')
  assert.equal(await title.inputValue(), '图片'.repeat(9) + '🌟封')
  await title.fill('横版')
  await click('预检并核对（4）')
  await page.getByRole('alert').filter({ hasText: '正文' }).waitFor()
  assert.equal(store.history().length, 0)
  await page.getByLabel('正文', { exact: true }).fill('测试图文')
  await click('预检并核对（4）')
  await page.getByText(/预检通过，请核对后提交/).waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.equal(posts.length, 0)
  assert.equal(store.history().length, 0)
  const keys: string[] = []
  await page.route('**/api/jobs', async (route) => {
    const headers = route.request().headers()
    assert.ok(headers['x-checked-draft'])
    keys.push(headers['idempotency-key'])
    if (keys.length === 2) {
      await route.fetch()
      await route.fulfill({ status: 503, json: { error: '响应丢失' } })
    } else await route.continue()
  })
  await click('确认提交到 4 个目标')
  await page.getByRole('alert').filter({ hasText: '响应丢失' }).waitFor()
  await page.getByText(/已有 1 篇加入队列/).waitFor()
  await click('确认提交到 2 个目标')
  await page.getByRole('region', { name: '网盘素材分发' }).waitFor({ state: 'hidden' })
  while (queue.tasks.size) await Promise.all([...queue.tasks])
  assert.equal(keys.length, 3)
  assert.equal(keys[1], keys[2])
  assert.equal(store.history().length, 2)
  assert.equal(posts.length, 4)
  for (const job of store.history()) {
    const file = store.file(job.draft.media[0])
    assert.equal(posts.filter((set) => set[0] === file).length, 2)
    assert.deepEqual(readFileSync(file), job.draft.kind === 'video' ? video : png)
  }
  assert.equal(downloads.length, 2)
  assert.deepEqual(errors, [])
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
  await page.getByRole('textbox', { name: '分享链接', exact: true }).fill(share.link)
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
