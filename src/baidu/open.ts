import { Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import { z } from 'zod'
import { Problem } from '../workspace/errors.ts'
import { parseDriveJson } from './cli.ts'

const fault = () => new Problem('网盘开放平台读取失败，请检查授权范围和令牌有效期', 502)
export class StaleToken extends Problem {
  constructor() {
    super('百度网盘令牌已失效，请重新授权。', 401)
  }
}

// Optional, separately authorized access to existing folders outside bdpan's app directory.
export function openDrive(token: string, request = fetch) {
  async function query(method: 'list' | 'filemetas', params: Record<string, string>) {
    if (!token) throw new Problem('尚未配置百度网盘开放平台授权', 409)
    const url = new URL(
      'https://pan.baidu.com/rest/2.0/xpan/' + (method === 'list' ? 'file' : 'multimedia'),
    )
    url.search = new URLSearchParams({ method, ...params, access_token: token }).toString()
    const response = await request(url, { redirect: 'error', signal: AbortSignal.timeout(30000) }).catch(
      () => {
        throw fault()
      },
    )
    const body = await response
      .text()
      .then(parseDriveJson)
      .catch(() => {
        throw fault()
      })
    const data = body?.data ?? body
    const errno = body?.errno || data?.errno || body?.error_code
    if ([110, 111, 20040].includes(errno)) throw new StaleToken()
    if (response.status === 403 || [-6, -7, -10, 6, 20031].includes(errno))
      throw new Problem('百度未允许读取该目录或文件，请核对授权范围和应用的查看、下载权限。', 403)
    if (!response.ok || body?.errno !== 0 || errno || !Array.isArray(data.list)) throw fault()
    return data.list as unknown[]
  }
  function decode(value: string) {
    try {
      return decodeURIComponent(value)
    } catch {
      return value
    }
  }
  return {
    async list(path: string, start: number, limit: number, foldersOnly = false) {
      const files = await query('list', {
        dir: path || '/',
        start: String(start),
        limit: String(limit),
        ...(foldersOnly ? { folder: '1' } : {}),
      })
      return files.map((raw) => {
        if (foldersOnly) {
          const folder = z.object({ path: z.string(), isdir: z.literal(1).optional() }).safeParse(raw)
          if (folder.success) {
            const absolute = decode(folder.data.path)
            const name = absolute.split('/').at(-1)!
            if (!name || absolute !== path + '/' + name) throw fault()
            return { name, key: 'folder:' + absolute, dir: true, size: 0 }
          }
        }
        const item = z
          .object({
            fs_id: z.union([z.int().positive(), z.string().regex(/^\d+$/)]),
            isdir: z.union([z.literal(0), z.literal(1)]),
            server_filename: z.string(),
            path: z.string().optional(),
            size: z.int().nonnegative().optional(),
          })
          .safeParse(raw)
        if (!item.success) throw fault()
        const f = item.data
        const name = decode(f.server_filename)
        if (
          (!f.isdir && f.size === undefined) ||
          (f.path !== undefined && decode(f.path) !== path + '/' + name)
        )
          throw fault()
        return { name, key: String(f.fs_id), dir: !!f.isdir, size: f.size ?? 0 }
      })
    },
    async read(file: { key: string; size: number; name: string; path: string }) {
      if (!/^\d+$/.test(file.key)) throw fault()
      const list = await query('filemetas', { fsids: '[' + file.key + ']', dlink: '1' })
      const parsed = z
        .object({
          fs_id: z.union([z.int(), z.string()]),
          size: z.int(),
          dlink: z.url(),
          filename: z.string().optional(),
          server_filename: z.string().optional(),
          path: z.string().optional(),
          errno: z.literal(0).optional(),
        })
        .safeParse(list[0])
      if (
        !parsed.success ||
        String(parsed.data.fs_id) !== file.key ||
        parsed.data.size !== file.size ||
        (parsed.data.path !== undefined && decode(parsed.data.path) !== file.path) ||
        decode(
          parsed.data.filename ??
            parsed.data.server_filename ??
            parsed.data.path?.split('/').at(-1) ??
            '',
        ) !== file.name
      )
        throw fault()
      let url = new URL(parsed.data.dlink)
      if (url.origin !== 'https://d.pcs.baidu.com') throw fault()
      url.searchParams.set('access_token', token)
      const signal = AbortSignal.timeout(4 * 3600000)
      for (let i = 0; i < 5; i++) {
        if (
          url.protocol !== 'https:' ||
          url.port ||
          url.username ||
          url.password ||
          !(
            url.hostname === 'd.pcs.baidu.com' ||
            url.hostname.endsWith('.baidupcs.com') ||
            url.hostname.endsWith('.pcs.baidu.com')
          )
        )
          throw fault()
        const res = await request(url, {
          redirect: 'manual',
          signal,
          headers: { 'User-Agent': 'pan.baidu.com' },
        }).catch(() => {
          throw fault()
        })
        if (res.status === 200 && res.body) return Readable.fromWeb(res.body as ReadableStream)
        await res.body?.cancel()
        const location = res.headers.get('location')
        if (!location || ![301, 302, 303, 307, 308].includes(res.status)) throw fault()
        url = new URL(location, url)
      }
      throw fault()
    },
  }
}
