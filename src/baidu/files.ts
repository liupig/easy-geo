import { randomUUID } from 'node:crypto'
import { extname } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { Problem } from '../workspace/errors.ts'
import { photoLimit, videoLimit } from '../workspace/uploads.ts'
import type { Invoke } from './cli.ts'
import type { openDrive } from './open.ts'

export const browse = z.strictObject({
  source: z.enum(['drive', 'share', 'open', 'oauth']),
  grantId: z.uuid().optional(),
  path: z.string().max(2048).default(''),
  page: z.int().min(1).max(10000).default(1),
  link: z.string().trim().max(2048).optional(),
  pwd: z.string().trim().max(12).optional(),
})
export type Browse = z.input<typeof browse>
export type Entry = { name: string; path: string; key: string; dir: boolean; size: number }
export type Listing = { items: Entry[]; more: boolean; virtual?: boolean }
export const pageSize = 100
const invalid = () => new Problem('百度返回的文件信息不完整或与当前目录不符，请刷新列表后重试。', 502)
const record = z.record(z.string(), z.unknown())
export function object(value: unknown) {
  const parsed = record.safeParse(value)
  if (!parsed.success) throw invalid()
  return parsed.data
}

export function validName(name: string) {
  return !!name && name !== '.' && name !== '..' && !/[/\\\x00-\x1f]|%(?:2f|5c|2e|25)/i.test(name)
}

// Only relative paths inside the CLI's app directory can be write targets.
export const folderName = z
  .string()
  .min(1)
  .max(255)
  .refine((name) => validName(name) && name === name.trim() && !/[:*?"<>|]|\.$/.test(name))
export const folderPath = z
  .string()
  .max(1800)
  .refine(
    (path) =>
      !path ||
      (!path.startsWith('-') && path.split('/').every((part) => folderName.safeParse(part).success)),
  )
export const childPath = (parent: string, name: string) => (parent ? parent + '/' : '') + name

function shareArgs(input: Browse) {
  let link: URL
  try {
    link = new URL(input.link ?? '')
  } catch {
    throw new Problem('请粘贴完整的百度网盘分享链接')
  }
  if (
    link.origin !== 'https://pan.baidu.com' ||
    link.username ||
    link.password ||
    !/^\/s\/[A-Za-z0-9_-]+\/?$/.test(link.pathname)
  )
    throw new Problem('仅支持 https://pan.baidu.com/s/ 开头的分享链接')
  const pwd = input.pwd || link.searchParams.get('pwd') || ''
  if (pwd && !/^[a-z0-9]{4}$/i.test(pwd)) throw new Problem('请检查四位提取码')
  return [link.origin + link.pathname, ...(pwd ? ['-p', pwd] : [])]
}

function entry(raw: unknown, share: boolean, parent: string): Entry {
  const row = object(raw)
  const name = row.server_filename ?? row.name ?? row.filename
  const dir = row.isdir ?? row.is_dir
  const key = row.fsid ?? row.fs_id
  if (
    typeof name !== 'string' ||
    !validName(name) ||
    ![0, 1, true, false].includes(dir as number) ||
    !(typeof key === 'string' || Number.isSafeInteger(key)) ||
    !/^[1-9]\d*$/.test(String(key)) ||
    !Number.isSafeInteger(row.size) ||
    Number(row.size) < 0
  )
    throw invalid()
  const path = share ? row.path : (parent ? parent + '/' : '') + name
  if (typeof path !== 'string' || !path || path.split('/').at(-1) !== name) throw invalid()
  if (!share && row.path !== '/apps/bdpan/' + path && row.path !== path) throw invalid()
  return { name, key: String(key), size: Number(row.size), dir: !!dir, path }
}

// bdpan 3.9.0 reports the directory itself when a query has no matches.
// Its --folder results can also contain just a path, with zeroed file metadata.
// Only use such rows for navigation, and only for direct children of the requested path.
function driveEntries(rows: unknown[], parent: string, foldersOnly: boolean): Entry[] {
  const items: Entry[] = []
  for (const raw of rows) {
    const row = object(raw)
    const path = typeof row.path === 'string' ? row.path.replace(/^\/apps\/bdpan\//, '') : ''
    const name = row.server_filename ?? row.name ?? row.filename
    const dir = row.isdir ?? row.is_dir
    if (parent && path === parent && (dir === true || dir === 1) && name === parent.split('/').at(-1))
      continue
    if (foldersOnly && name === '' && String(row.fsid ?? row.fs_id) === '0' && row.size === 0) {
      const leaf = path.split('/').at(-1) ?? ''
      if (!validName(leaf) || path !== childPath(parent, leaf)) throw invalid()
      items.push({ name: leaf, path, key: 'folder:' + path, dir: true, size: 0 })
      continue
    }
    const item = entry(row, false, parent)
    if (!foldersOnly || item.dir) items.push(item)
  }
  return items
}

export function files(invoke: Invoke, open: ReturnType<typeof openDrive>) {
  async function list(input: z.output<typeof browse>, foldersOnly = false): Promise<Listing> {
    const { source, path, page } = input
    const start = (page - 1) * pageSize
    if (path) {
      const relative = source === 'drive' ? path : path.replace(/^[/]/, '')
      if (path.startsWith('-') || !relative.split('/').every(validName))
        throw new Problem('网盘目录无效')
    }
    if (source === 'open' || source === 'oauth') {
      const found = await open.list(path, start, pageSize, foldersOnly)
      return {
        items: found
          .filter((f) => !foldersOnly || f.dir)
          .map((f) => {
            if (!validName(f.name)) throw invalid()
            return { ...f, path: path + '/' + f.name }
          }),
        more: found.length === pageSize,
      }
    }
    if (source === 'drive') {
      const result = await invoke([
        'ls',
        ...(path ? [path] : []),
        ...(foldersOnly ? ['--folder'] : []),
        '--start',
        String(start),
        '--limit',
        String(pageSize),
      ])
      if (!Array.isArray(result)) throw invalid()
      return {
        items: driveEntries(result, path, foldersOnly),
        more: result.length === pageSize,
      }
    }
    const result = object(
      await invoke([
        'transfer',
        'list',
        ...shareArgs(input),
        '--page',
        String(page),
        '--page-size',
        String(pageSize),
        ...(path ? ['--source-dir', path] : []),
      ]),
    )
    const data = result.data ? object(result.data) : result
    const rows = data.list ?? data.items ?? data.files
    if (!Array.isArray(rows)) throw invalid()
    return {
      items: rows.map((r) => entry(r, true, path)),
      more: !!data.has_more || rows.length === pageSize,
    }
  }

  async function mkdir(path: string) {
    if (!path || !folderPath.safeParse(path).success) throw new Problem('请检查网盘文件夹名称')
    const made = object(await invoke(['mkdir', path]))
    if (made.status !== 'ok' && made.code !== 0) throw new Problem('无法创建网盘文件夹', 502)
  }

  async function transfer(input: Browse, file: Entry, folder: string) {
    // A fresh directory makes the asynchronous result unambiguous even for repeated names.
    const dest = childPath(folder, 'EasyGEO-' + randomUUID().slice(0, 12))
    await mkdir(dest)
    const reply = object(
      await invoke(['transfer', 'select', ...shareArgs(input), '--fsid', file.key, '-d', dest]),
    )
    const data = reply.data ? object(reply.data) : reply
    if (!['submitted', 'success', 'succeeded', 'completed', 'ok'].includes(String(data.status)))
      throw new Problem('转存结果不明，请检查网盘目录 ' + dest, 502)
    const deadline = Date.now() + 24000
    for (let i = 0; i < 12 && Date.now() < deadline; i++) {
      if (i) await delay(2000)
      const listing = await list({ source: 'drive', path: dest, page: 1 }).catch(() => null)
      const match = listing?.items.find((f) => !f.dir && f.name === file.name && f.size === file.size)
      if (match) return match
    }
    throw new Problem(
      '百度已接收转存，文件还未就绪。稍后请从「我的网盘」打开 ' + dest + ' 导入，请勿重复转存。',
      409,
    )
  }
  return { list, mkdir, transfer }
}

export function checkFile(file: Entry) {
  const ext = extname(file.name).toLowerCase()
  const video = ['.mov', '.mp4'].includes(ext)
  if (file.dir || (!video && !['.jpg', '.jpeg', '.png'].includes(ext)) || file.size < 1)
    throw new Problem('请选择非空的 MP4、MOV、JPG 或 PNG 文件')
  if (file.size > (video ? videoLimit : photoLimit))
    throw new Problem('视频上限 2 GB，图片上限 20 MB', 413)
  return ext
}
