import { open } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { Problem } from '../workspace/errors.ts'
import { parseDriveJson } from './cli.ts'

const blockSize = 4 * 1024 ** 2
const failed = () =>
  new Problem('百度未确认写入。请检查目录写入权限、剩余空间和网盘记录，避免重复上传。', 502)

// The open-platform grant is independent of bdpan. Do not follow redirects or
// fall back to another account / folder when a write is refused.
export function openWriter(token: string, request = fetch) {
  async function send(
    method: 'precreate' | 'create' | 'file' | 'superfile2',
    fields: Record<string, string>,
    bytes?: Uint8Array<ArrayBuffer>,
  ) {
    if (!token) throw new Problem('请先连接其他授权目录', 409)
    const url = new URL(
      bytes
        ? 'https://d.pcs.baidu.com/rest/2.0/pcs/' + method
        : 'https://pan.baidu.com/rest/2.0/xpan/file',
    )
    url.search = new URLSearchParams({
      method: bytes ? 'upload' : method,
      access_token: token,
      ...(bytes ? fields : {}),
    }).toString()
    const form = new FormData()
    if (bytes) form.append('file', new Blob([bytes]), 'file')
    const response = await request(url, {
      method: 'POST',
      body: bytes ? form : new URLSearchParams(fields),
      redirect: 'error',
      signal: AbortSignal.timeout(180000),
    }).catch(() => {
      throw failed()
    })
    if (!response.ok) throw failed()
    const result = await response
      .text()
      .then(parseDriveJson)
      .catch(() => {
        throw failed()
      })
    if (
      !result ||
      result.error_code ||
      (bytes ? result.errno && result.errno !== 0 : result.errno !== 0)
    )
      throw failed()
    return result
  }
  return {
    async mkdir(path: string) {
      const result = await send('create', { path, isdir: '1', rtype: '0' })
      if (result.isdir !== 1 || result.path !== path) throw failed()
    },
    async upload(local: string, path: string, size: number) {
      if (!token) throw new Problem('请先连接其他授权目录', 409)
      const file = await open(local, 'r')
      async function block(index: number) {
        const position = index * blockSize
        const bytes = new Uint8Array(Math.min(blockSize, size - position))
        const { bytesRead } = await file.read(bytes, 0, bytes.length, position)
        if (bytesRead !== bytes.length) throw new Problem('本机素材已变化，请重新导入', 409)
        return bytes
      }
      try {
        let result
        if (size <= blockSize) {
          result = await send('file', { path, ondup: 'newcopy' }, await block(0))
        } else {
          const hashes: string[] = []
          for (let i = 0; i * blockSize < size; i++)
            hashes.push(
              createHash('md5')
                .update(await block(i))
                .digest('hex'),
            )
          const meta = { path, size: String(size), isdir: '0', rtype: '1' }
          const pre = await send('precreate', {
            ...meta,
            autoinit: '1',
            block_list: JSON.stringify(hashes),
          })
          if (pre.return_type === 2) {
            if (typeof pre.info?.path !== 'string') throw failed()
            result = pre.info
          } else {
            if (typeof pre.uploadid !== 'string' || !pre.uploadid) throw failed()
            const pending = pre.block_list ?? hashes.map((_, index) => index)
            if (!Array.isArray(pending) || pending.length > hashes.length) throw failed()
            for (const index of pending.length ? pending : [0]) {
              if (!Number.isSafeInteger(index) || index < 0 || index >= hashes.length) throw failed()
              const part = await send(
                'superfile2',
                { path, uploadid: pre.uploadid, type: 'tmpfile', partseq: String(index) },
                await block(index),
              )
              if (typeof part.md5 !== 'string' || !part.md5) throw failed()
              hashes[index] = part.md5
            }
            result = await send('create', {
              ...meta,
              uploadid: pre.uploadid,
              block_list: JSON.stringify(hashes),
            })
          }
        }
        const saved = result.path
        if (
          typeof saved !== 'string' ||
          result.size !== size ||
          saved.slice(0, saved.lastIndexOf('/') + 1) !== path.slice(0, path.lastIndexOf('/') + 1) ||
          !saved.split('/').at(-1)
        )
          throw failed()
        return { name: saved.split('/').at(-1), action: saved === path ? 'created' : 'renamed' }
      } finally {
        await file.close()
      }
    },
  }
}
