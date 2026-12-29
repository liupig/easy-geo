import { join, extname } from 'node:path'
import { createWriteStream } from 'node:fs'
import { unlink, open } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { Transform, type Readable } from 'node:stream'
import { createHash, randomUUID } from 'node:crypto'
import { Problem } from '../store.ts'
import type { Media } from '../shared.ts'
import { atomic } from './db.ts'
import type { Context } from './context.ts'
export const videoLimit = 2 * 1024 ** 3,
  photoLimit = 20 * 1024 ** 2
async function verify(path: string, ext: string) {
  const f = await open(path, 'r')
  try {
    const b = Buffer.alloc(16)
    await f.read(b)
    const signature = b.toString('hex')
    if (ext === '.png') return signature.startsWith('89504e470d0a1a0a')
    if (ext === '.jpg' || ext === '.jpeg') return signature.startsWith('ffd8ff')
    return ['ftyp', 'moov', 'mdat', 'wide'].includes(b.toString('ascii', 4, 8))
  } finally {
    await f.close()
  }
}

export function uploadRoutes({ app, store }: Context, mediaDir: string) {
  app.post('/api/media', async (req, rep) => {
    const item = await req.file()
    if (!item) throw new Problem('请选择文件')
    const media = await saveMedia(store, mediaDir, item.filename, item.file)
    return rep.code(201).send(media)
  })
}

// Local uploads and private cloud downloads must pass exactly the same checks.
export async function saveMedia(
  store: Context['store'],
  mediaDir: string,
  filename: string,
  file: Readable & { truncated?: boolean },
  expectedSize?: number,
  onProgress?: (bytes: number) => void,
) {
  const ext = extname(filename).toLowerCase()
  if (!['.mp4', '.mov', '.jpg', '.png', '.jpeg'].includes(ext)) {
    file.resume()
    throw new Problem('请上传 MP4、MOV、JPG 或 PNG')
  }
  const id = randomUUID(),
    target = join(mediaDir, id + ext),
    video = ext === '.mp4' || ext === '.mov'
  const out = createWriteStream(target, { flags: 'wx', mode: 0o600 })
  try {
    const sha = createHash('sha256')
    let bytes = 0
    await pipeline(
      file,
      new Transform({
        transform(chunk, _encoding, next) {
          bytes += chunk.length
          if (bytes > (video ? videoLimit : photoLimit)) {
            next(new Problem(video ? '视频上限 2 GB' : '图片上限 20 MB', 413))
            return
          }
          if (expectedSize !== undefined && bytes > expectedSize) {
            next(new Problem('网盘文件大小已变化，请重新选择', 409))
            return
          }
          sha.update(chunk)
          onProgress?.(bytes)
          next(null, chunk)
        },
      }),
      out,
    )
    if (file.truncated) throw new Problem('视频上限 2 GB，图片上限 20 MB', 413)
    if (expectedSize !== undefined && out.bytesWritten !== expectedSize)
      throw new Problem('网盘文件下载不完整，请重新选择', 409)
    if (!(await verify(target, ext))) throw new Problem('文件格式与扩展名不符')
    const media: Media = {
      id,
      kind: video ? 'video' : 'photo',
      size: out.bytesWritten,
      name: filename.slice(0, 200),
    }
    atomic(store.db, () => {
      store.addMedia(media, ext)
      store.db.prepare('INSERT INTO media_digests VALUES(?,?)').run(id, sha.digest('hex'))
    })
    return media
  } catch (e) {
    await unlink(target).catch(() => {})
    throw e
  }
}
