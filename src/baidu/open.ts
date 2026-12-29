import { Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import { z } from 'zod'
import { Problem } from '../workspace/errors.ts'
import { parseDriveJson } from './cli.ts'

const fault = () => new Problem('网盘开放平台读取失败，请检查授权范围和令牌有效期', 502)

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
    if (!response.ok) throw fault()
    const body = await response
      .text()
      .then(parseDriveJson)
      .catch(() => {
        throw fault()
      })
    if (body?.errno !== 0 || !Array.isArray(body.list)) throw fault()
    return body.list as unknown[]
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
        const item = z
          .object({
            fs_id: z.union([z.int().positive(), z.string().regex(/^\d+$/)]),
            isdir: z.union([z.literal(0), z.literal(1)]),
            server_filename: z.string(),
            size: z.int().nonnegative(),
          })
          .safeParse(raw)
        if (!item.success) throw fault()
        const f = item.data
        return { name: decode(f.server_filename), key: String(f.fs_id), dir: !!f.isdir, size: f.size }
      })
    },
    async read(file: { key: string; size: number; name: string }) {
      if (!/^\d+$/.test(file.key)) throw fault()
      const list = await query('filemetas', { fsids: '[' + file.key + ']', dlink: '1' })
      const parsed = z
        .object({
          fs_id: z.union([z.int(), z.string()]),
          size: z.int(),
          dlink: z.url(),
          filename: z.string(),
          errno: z.literal(0).optional(),
        })
        .safeParse(list[0])
      if (
        !parsed.success ||
        String(parsed.data.fs_id) !== file.key ||
        parsed.data.size !== file.size ||
        decode(parsed.data.filename) !== file.name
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
