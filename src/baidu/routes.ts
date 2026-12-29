import { createReadStream, existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { lstat, mkdtemp, rm } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { z } from 'zod'
import type { Context } from '../workspace/context.ts'
import { Problem } from '../workspace/errors.ts'
import { saveMedia } from '../workspace/uploads.ts'
import { seal } from '../session.ts'
import { cli, type Invoke } from './cli.ts'
import {
  browse,
  checkFile,
  childPath,
  files,
  folderName,
  folderPath,
  object,
  validName,
} from './files.ts'
import { openDrive } from './open.ts'
import { openWriter } from './open-upload.ts'

export type BaiduOptions = { invoke?: Invoke; token?: string; request?: typeof fetch }

export function baiduRoutes({ app, store }: Context, options: BaiduOptions = {}) {
  const invoke = options.invoke ?? cli(store.dir)
  const configured = options.token ?? process.env.EASY_GEO_BAIDU_ACCESS_TOKEN ?? ''
  const grantFile = join(store.dir, 'baidu-open.sealed')
  const grantPrefix = 'easy-geo/baidu-open/v1:'
  let remembered = false
  let token = configured
  function access(key: string) {
    const open = openDrive(key, options.request)
    return { open, drive: files(invoke, open), writer: openWriter(key, options.request) }
  }
  let current = access(token)
  app.addHook('onReady', async () => {
    if (configured || !existsSync(grantFile)) return
    remembered = true
    try {
      const grant = await seal(readFileSync(grantFile, 'utf8'), true)
      if (!grant.startsWith(grantPrefix)) return
      token = grant.slice(grantPrefix.length)
      current = access(token)
    } catch {
      // A migrated or unreadable grant must not block bdpan or the rest of the app.
      token = ''
    }
  })
  const mediaDir = join(store.dir, 'media')
  const confirm = z.strictObject({ confirm: z.literal(true) })
  const destination = {
    folder: folderPath.default(''),
    target: z.enum(['drive', 'open']).default('drive'),
  }
  const selection = browse.extend({
    downloadId: z.uuid().optional(),
    folder: folderPath.default(''),
    key: z.string().regex(/^[1-9]\d*$/),
    name: z.string().min(1).max(255),
    size: z.int().positive(),
    confirm: z.literal(true),
  })
  app.post('/api/baidu/open', async (req) => {
    if (token || remembered) throw new Problem('已有开放平台授权，请先断开再连接', 409)
    const input = confirm
      .extend({
        remember: z.boolean().default(false),
        token: z
          .string()
          .trim()
          .min(12)
          .max(2048)
          .regex(/^[!-~]+$/),
      })
      .parse(req.body)
    const next = access(input.token)
    await next.open.list('', 0, 1)
    const encrypted = input.remember
      ? await seal(grantPrefix + input.token).catch(() => {
          throw new Problem('本机加密失败，未保存授权。可取消勾选后临时连接。', 500)
        })
      : ''
    if (token || remembered) throw new Problem('开放平台授权已更改，请刷新', 409)
    if (encrypted) {
      try {
        writeFileSync(grantFile, encrypted, { flag: 'wx', mode: 0o600 })
      } catch {
        throw new Problem('无法保存开放平台授权，请检查本机数据目录。', 500)
      }
      remembered = true
    }
    current = next
    token = input.token
    return { open: true }
  })
  app.delete('/api/baidu/open', async () => {
    if (configured) throw new Problem('请移除服务端的开放平台环境变量并重启', 409)
    if (remembered && existsSync(grantFile)) unlinkSync(grantFile)
    remembered = false
    current = access('')
    token = ''
    return { open: false }
  })
  app.get('/api/baidu', async () => {
    const scope = () => ({
      open: !!token,
      downloadProgress: true,
      ...(remembered ? { remembered: true } : token && !configured ? { temporary: true } : {}),
    })
    try {
      const state = object(await invoke(['whoami']))
      const connected = state.authenticated === true && state.has_valid_token === true
      const username = connected && typeof state.username === 'string' ? state.username.trim() : ''
      return { connected, ...scope(), ...(username && { username }) }
    } catch (e) {
      if (!(e instanceof Problem)) throw e
      return { connected: false, ...scope(), error: e.message }
    }
  })
  app.post('/api/baidu/login', async (req) => {
    confirm.parse(req.body)
    const result = object(await invoke(['login', '--auth-confirmed']))
    const data = object(result.data)
    if (result.code === 0 && data.status === 'authenticated') return { connected: true }
    if (
      data.status === 'authorization_required' &&
      typeof data.auth_url === 'string' &&
      URL.canParse(data.auth_url)
    ) {
      const u = new URL(data.auth_url)
      if (
        u.protocol === 'https:' &&
        !u.username &&
        !u.password &&
        !u.port &&
        (u.hostname === 'baidu.com' || u.hostname.endsWith('.baidu.com'))
      )
        return { connected: false, url: data.auth_url }
    }
    throw new Problem('未能取得有效的百度授权链接', 502)
  })
  app.delete('/api/baidu', async () => {
    await invoke(['logout'])
    return { connected: false }
  })
  app.post('/api/baidu/list', (req) => {
    const { foldersOnly, ...input } = browse
      .extend({ foldersOnly: z.boolean().optional() })
      .parse(req.body)
    if (foldersOnly && input.source === 'share') throw new Problem('无法上传到分享目录')
    return current.drive.list(input, foldersOnly)
  })
  app.post('/api/baidu/mkdir', async (req) => {
    const { folder, name, target } = confirm.extend({ ...destination, name: folderName }).parse(req.body)
    const path = childPath(folder, name)
    if (!folderPath.safeParse(path).success) throw new Problem('请检查网盘文件夹名称')
    if (target === 'open') await current.writer.mkdir('/' + path)
    else await current.drive.mkdir(path)
    return { path }
  })
  app.post('/api/baidu/upload', async (req) => {
    const { id, folder, target } = confirm.extend({ id: z.uuid(), ...destination }).parse(req.body)
    const { writer } = current
    const item = store.media([id])[0]
    if (!item) throw new Problem('素材不存在', 404)
    const file = store.file(id)
    const stats = await lstat(file).catch(() => null)
    if (!stats?.isFile() || stats.size !== item.size)
      throw new Problem('本机素材已变化，请重新导入', 409)
    const ext = extname(file)
    const name = item.name
      .replace(/\.[^.]*$/, '')
      .replace(/[\\/:*?"<>|\x00-\x1f%]/g, '_')
      .trim()
      .replace(/^[-.]+/, '')
      .slice(0, 170)
    const remote = childPath(folder, (name || item.id) + ext)
    if (target === 'open') return writer.upload(file, '/' + remote, item.size)
    const result = object(await invoke(['upload', file, remote]))
    const data = object(result.data)
    const saved = data.saved_path ?? data.remote_path
    const reported =
      typeof saved === 'string' ? saved.replace(/^\/?(?:apps|我的应用数据)\/bdpan\//, '') : ''
    const basename = reported.split('/').at(-1) ?? ''
    if (
      result.code !== 0 ||
      !['created', 'unchanged', 'renamed'].includes(String(data.action)) ||
      !validName(basename) ||
      reported !== childPath(folder, basename)
    )
      throw new Problem('上传结果不明，请先核实网盘中的文件', 502)
    return { name: basename, action: data.action }
  })
  // A random per-request ID lets the UI follow a long transfer. Never accept
  // local paths from the client or expose filenames through this endpoint.
  const progress = new Map<string, () => Promise<number>>()
  app.get('/api/baidu/progress/:id', async (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params)
    const read = progress.get(id)
    return { bytes: read ? await read() : null }
  })
  async function download(input: z.output<typeof selection>) {
    const { drive, open } = current
    const { downloadId } = input
    const listing = await drive.list(input)
    const selected = listing.items.find(
      (f) => f.key === input.key && f.name === input.name && f.size === input.size,
    )
    if (!selected) throw new Problem('文件已变化，请刷新列表后重新选择', 409)
    const ext = checkFile(selected)
    if (input.source === 'open') {
      const stream = await open.read(selected)
      let received = 0
      if (downloadId) progress.set(downloadId, async () => received)
      return saveMedia(store, mediaDir, selected.name, stream, selected.size, (bytes) => {
        received = bytes
      })
    }
    const file =
      input.source === 'share' ? await drive.transfer(input, selected, input.folder) : selected
    if (file.path.startsWith('-')) throw new Problem('请先在网盘中修改以短横线开头的文件名')
    const temp = await mkdtemp(join(store.dir, 'baidu-import-'))
    try {
      const local = join(temp, 'asset' + ext)
      if (downloadId) {
        // bdpan writes a .part file and renames it on completion.
        progress.set(downloadId, async () => {
          const part = await lstat(local + '.part').catch(() => null)
          const stat = part ?? (await lstat(local).catch(() => null))
          return stat?.isFile() ? Math.min(stat.size, file.size) : 0
        })
      }
      const result = object(await invoke(['download', file.path, local]))
      const stat = await lstat(local).catch(() => null)
      if (result.code !== 0 || !stat?.isFile() || stat.size !== file.size)
        throw new Problem('网盘文件没有完整下载，未加入素材库', 502)
      return await saveMedia(store, mediaDir, file.name, createReadStream(local), file.size)
    } finally {
      await rm(temp, { recursive: true, force: true })
    }
  }
  app.post('/api/baidu/import', async (req, rep) => {
    const input = selection.parse(req.body)
    const id = input.downloadId
    if (id && progress.has(id)) throw new Problem('本次下载仍在进行中', 409)
    if (id) progress.set(id, async () => 0)
    try {
      return rep.code(201).send(await download(input))
    } finally {
      if (id) progress.delete(id)
    }
  })
}
