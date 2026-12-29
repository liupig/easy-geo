import { createReadStream } from 'node:fs'
import { lstat, mkdtemp, rm } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { z } from 'zod'
import type { Context } from '../workspace/context.ts'
import { Problem } from '../workspace/errors.ts'
import { saveMedia } from '../workspace/uploads.ts'
import { cli, type Invoke } from './cli.ts'
import { browse, checkFile, files, object, validName } from './files.ts'
import { openDrive } from './open.ts'

export type BaiduOptions = { invoke?: Invoke; token?: string; request?: typeof fetch }

export function baiduRoutes({ app, store }: Context, options: BaiduOptions = {}) {
  const invoke = options.invoke ?? cli(store.dir)
  const token = options.token ?? process.env.EASY_GEO_BAIDU_ACCESS_TOKEN ?? ''
  const open = openDrive(token, options.request)
  const drive = files(invoke, open)
  const mediaDir = join(store.dir, 'media')
  const confirm = z.strictObject({ confirm: z.literal(true) })
  const selection = browse.extend({
    key: z.string().regex(/^[1-9]\d*$/),
    name: z.string().min(1).max(255),
    size: z.int().positive(),
    confirm: z.literal(true),
  })
  app.get('/api/baidu', async () => {
    try {
      const state = object(await invoke(['whoami']))
      const connected = state.authenticated === true && state.has_valid_token === true
      const username = connected && typeof state.username === 'string' ? state.username.trim() : ''
      return { connected, open: !!token, ...(username && { username }) }
    } catch (e) {
      if (!(e instanceof Problem)) throw e
      return { connected: false, open: !!token, error: e.message }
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
  app.post('/api/baidu/list', (req) => drive.list(browse.parse(req.body)))
  app.post('/api/baidu/upload', async (req) => {
    const { id } = confirm.extend({ id: z.uuid() }).parse(req.body)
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
    const remote = (name || item.id) + ext
    const result = object(await invoke(['upload', file, remote]))
    const data = object(result.data)
    const saved = data.saved_path ?? data.remote_path
    if (
      result.code !== 0 ||
      !['created', 'unchanged', 'renamed'].includes(String(data.action)) ||
      typeof saved !== 'string' ||
      !validName(saved.split('/').at(-1) ?? '')
    )
      throw new Problem('上传结果不明，请先核实网盘中的文件', 502)
    return { name: saved.split('/').at(-1), action: data.action }
  })
  app.post('/api/baidu/import', async (req, rep) => {
    const input = selection.parse(req.body)
    const listing = await drive.list(input)
    const selected = listing.items.find(
      (f) => f.key === input.key && f.name === input.name && f.size === input.size,
    )
    if (!selected) throw new Problem('文件已变化，请刷新列表后重新选择', 409)
    const ext = checkFile(selected)
    if (input.source === 'open') {
      const stream = await open.read(selected)
      return rep.code(201).send(await saveMedia(store, mediaDir, selected.name, stream, selected.size))
    }
    const file = input.source === 'share' ? await drive.transfer(input, selected) : selected
    if (file.path.startsWith('-')) throw new Problem('请先在网盘中修改以短横线开头的文件名')
    const temp = await mkdtemp(join(store.dir, 'baidu-import-'))
    let media
    try {
      const local = join(temp, 'asset' + ext)
      const result = object(await invoke(['download', file.path, local]))
      const stat = await lstat(local).catch(() => null)
      if (result.code !== 0 || !stat?.isFile() || stat.size !== file.size)
        throw new Problem('网盘文件没有完整下载，未加入素材库', 502)
      media = await saveMedia(store, mediaDir, file.name, createReadStream(local), file.size)
    } finally {
      await rm(temp, { recursive: true, force: true })
    }
    return rep.code(201).send(media)
  })
}
