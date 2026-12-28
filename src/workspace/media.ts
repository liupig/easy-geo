import { z } from 'zod'
import { readFile, writeFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import sharp from 'sharp'
import { remoteImage } from './remote-image.ts'
import { imageFile, importMarkdown, planMarkdown } from './markdown-import.ts'
import { photoLimit } from './uploads.ts'
import { atomic, uid } from './db.ts'
import { Problem } from './errors.ts'
import { idParams, type Context } from './context.ts'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, renameSync } from 'node:fs'
export function mediaRoutes({ app, store }: Context) {
  const db = store.db
  db.exec(
    `CREATE TABLE IF NOT EXISTS asset_labels(id TEXT PRIMARY KEY REFERENCES media(id) ON DELETE CASCADE, folder TEXT NOT NULL,tags TEXT NOT NULL,favorite INTEGER NOT NULL)`,
  )
  function references(id: string) {
    const refs = [
      ['recoveries', 'content', '自动保存'],
      ['drafts', 'content', '快捷草稿'],
      ['revisions', 'content', '内容库版本'],
      ['jobs', 'draft', '历史任务'],
      ['schedules', 'draft', '发布计划'],
    ]
      .filter(([table, col]) =>
        db.prepare('SELECT 1 FROM ' + table + ' WHERE instr(' + col + ',?)>0 LIMIT 1').get(id),
      )
      .map((a) => a[2])
    return refs
  }
  app.get('/api/assets/:id/references', (req) => references(idParams.parse(req.params).id))
  app.patch('/api/assets/:id', (req) => {
    const { id } = idParams.parse(req.params)
    const x = z
      .strictObject({
        name: z.string().trim().min(1).max(200),
        folder: z.string().trim().max(60),
        tags: z.string().trim().max(300),
        favorite: z.boolean(),
      })
      .parse(req.body)
    return atomic(db, () => {
      if (!db.prepare('UPDATE media SET name=? WHERE id=?').run(x.name, id).changes)
        throw new Problem('素材不存在', 404)
      db.prepare('INSERT OR REPLACE INTO asset_labels VALUES(?,?,?,?)').run(
        id,
        x.folder,
        x.tags,
        Number(x.favorite),
      )
      return { id }
    })
  })
  async function saveImage(output: Buffer, name: string, ext = '.jpg') {
    const asset = { id: uid(), name, kind: 'photo' as const, size: output.length }
    const path = join(store.dir, 'media', asset.id + ext)
    await writeFile(path, output, { flag: 'wx' })
    try {
      atomic(db, () => {
        store.addMedia(asset, ext)
        db.prepare('INSERT INTO media_digests VALUES(?,?)').run(
          asset.id,
          createHash('sha256').update(output).digest('hex'),
        )
      })
    } catch (e) {
      await unlink(path).catch(() => {})
      throw e
    }
    return asset
  }
  // No filesystem paths from Markdown are opened by the HTTP service.
  app.post('/api/markdown', async (req) => {
    const { source, kind, ids } = z
      .strictObject({
        source: z.string().max(100000),
        kind: z.enum(['article', 'photo']),
        ids: z.array(z.uuid()).optional(),
      })
      .parse(req.body)
    try {
      if (!ids) return planMarkdown(source, kind)
      const imported = importMarkdown(source, kind, ids)
      if (
        ids.some(
          (id) =>
            !db.prepare("SELECT 1 FROM media WHERE id=? AND kind='photo'").get(id) ||
            !existsSync(store.file(id)),
        )
      )
        throw Error('本地图片不存在，请重新导入')
      return imported
    } catch (e) {
      throw new Problem(e instanceof Error ? e.message : '无法解析 Markdown')
    }
  })
  app.post('/api/markdown/image', async (req) => {
    const file = await req.file({ limits: { fileSize: photoLimit } })
    if (!file) throw new Problem('请选择图片')
    if (!imageFile.test(file.filename)) {
      file.file.resume()
      throw new Problem('不支持的插图格式')
    }
    const data = await file.toBuffer()
    if (file.file.truncated || data.length > photoLimit) throw new Problem('单张插图上限为 20 MB', 413)
    const image = sharp(data, { limitInputPixels: 40_000_000 })
    const meta = await image.metadata().catch(() => undefined)
    if (!meta || !['jpeg', 'png', 'webp', 'gif', 'heif'].includes(meta.format ?? ''))
      throw new Problem('插图无法识别，请检查图片文件')
    if ((meta.pages ?? 1) > 1) throw new Problem('暂不支持动图，请选用静态插图')
    const jpeg = meta.format === 'jpeg'
    const ext = jpeg ? '.jpg' : '.png'
    const bytes =
      jpeg || meta.format === 'png'
        ? data
        : await image
            .rotate()
            .png()
            .toBuffer()
            .catch(() => undefined)
    if (!bytes || bytes.length > photoLimit) throw new Problem('图片转换失败或转换后超过 20 MB')
    return saveImage(bytes, file.filename.replace(/\.[^.]+$/, '').slice(0, 190) + ext, ext)
  })
  app.post('/api/assets/import', async (req) => {
    const { url } = z
      .strictObject({ url: z.string().max(2048), confirmDownload: z.literal(true) })
      .parse(req.body)
    const output = await remoteImage(url)
    return saveImage(output, new URL(url).hostname.slice(0, 150) + '-正文.jpg')
  })
  app.get('/api/assets', () =>
    db
      .prepare(
        'SELECT m.id,m.name,m.size,m.kind,a.tags,a.folder,a.favorite FROM media m LEFT JOIN asset_labels a USING(id) ORDER BY m.rowid DESC',
      )
      .all(),
  )
  // A small authenticated still avoids downloading an entire video into the editor.
  app.get('/api/assets/:id/poster', async (req, rep) => {
    const { id } = idParams.parse(req.params)
    if (store.media([id])[0]?.kind !== 'video') throw new Problem('没有视频素材', 404)
    const { stdout } = await promisify(execFile)(
      'ffmpeg',
      [
        '-nostdin',
        '-v',
        'error',
        '-protocol_whitelist',
        'file,pipe',
        '-f',
        'mov',
        '-i',
        store.file(id),
        '-vf',
        'thumbnail=8,scale=800:800:force_original_aspect_ratio=decrease',
        '-frames:v',
        '1',
        '-f',
        'image2pipe',
        '-vcodec',
        'mjpeg',
        'pipe:1',
      ],
      { encoding: 'buffer', windowsHide: true, timeout: 15000, maxBuffer: 4096 * 1024 },
    ).catch(() => {
      throw new Problem('无法读取视频预览', 422)
    })
    if (!stdout.length) throw new Problem('没有可用的视频帧', 422)
    return rep.type('image/jpeg').send(stdout)
  })
  app.get('/api/assets/:id', async (req, rep) => {
    const { id } = idParams.parse(req.params),
      m = store.media([id])[0],
      file = store.file(id)
    if (m?.kind !== 'photo') throw new Problem('只支持图片预览')
    return rep.type(file.endsWith('.png') ? 'image/png' : 'image/jpeg').send(createReadStream(file))
  })
  app.post('/api/assets/:id/derive', async (req) => {
    const { id } = idParams.parse(req.params),
      file = store.file(id),
      m = store.media([id])[0]
    const x = z
      .strictObject({
        width: z.number().int().min(100).max(4096),
        height: z.number().int().min(100).max(4096),
        seconds: z.number().min(0).max(86400).default(0),
        x: z.number().min(0).max(1).default(0.5),
        y: z.number().min(0).max(1).default(0.5),
        zoom: z.number().min(1).max(4).default(1),
      })
      .parse(req.body)
    let output: Buffer
    try {
      const source =
        m.kind === 'video'
          ? (
              await promisify(execFile)(
                'ffmpeg',
                [
                  '-nostdin',
                  '-v',
                  'error',
                  '-protocol_whitelist',
                  'file,pipe',
                  '-f',
                  'mov',
                  '-ss',
                  String(x.seconds),
                  '-i',
                  file,
                  '-frames:v',
                  '1',
                  '-f',
                  'image2pipe',
                  '-vcodec',
                  'png',
                  'pipe:1',
                ],
                { encoding: 'buffer', windowsHide: true, timeout: 30000, maxBuffer: 48 * 1024 * 1024 },
              )
            ).stdout
          : await readFile(file)
      const img = await sharp(source, { limitInputPixels: 50000000 })
        .rotate()
        .png()
        .toBuffer({ resolveWithObject: true })
      const { width: w, height: h } = img.info,
        scale = Math.min(w / x.width, h / x.height) / x.zoom,
        width = Math.max(1, Math.floor(scale * x.width)),
        height = Math.max(1, Math.floor(scale * x.height))
      output = await sharp(img.data)
        .extract({
          left: Math.round((w - width) * x.x),
          top: Math.round((h - height) * x.y),
          width,
          height,
        })
        .resize(x.width, x.height)
        .jpeg({ quality: 91 })
        .toBuffer()
    } catch {
      throw new Problem('无法解码，请检查文件、视频时间或本机 FFmpeg', 422)
    }
    return saveImage(output, m.name.slice(0, 140) + '-' + x.width + 'x' + x.height + '.jpg')
  })
  app.delete('/api/assets/:id', async (req) => {
    const { id } = idParams.parse(req.params)
    const refs = references(id)
    if (refs.length) throw new Problem('仍被引用 · ' + refs.join('、'), 409)
    const file = store.file(id),
      pending = file + '.removing'
    if (existsSync(file)) renameSync(file, pending)
    try {
      db.prepare('DELETE FROM media WHERE id=?').run(id)
    } catch (e) {
      if (existsSync(pending)) renameSync(pending, file)
      throw e
    }
    await unlink(pending).catch(() => {})
    return { removed: id }
  })
}
