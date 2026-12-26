import Fastify from 'fastify'
import multipart from '@fastify/multipart'
import { join, extname } from 'node:path'
import { existsSync, mkdirSync, createWriteStream, readFileSync, writeFileSync } from 'node:fs'
import { unlink, open } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { randomUUID, randomBytes } from 'node:crypto'
import { z } from 'zod'
import {
  catalog,
  issues,
  specFor,
  resolved,
  supports,
  variantErrors,
  type Draft,
  type Media,
  type Platform,
} from './shared.ts'
import { generateVariants, type Generator } from './ai.ts'
import { Problem, Store } from './store.ts'
import { BrowserDriver, type Driver } from './browser.ts'
import { Queue } from './queue.ts'

const platform = z.enum(catalog.map((p) => p.id))
const contentKind = z.enum(['video', 'photo', 'article', 'post'])
const tags = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .max(30)
      .regex(/^[^,#，\n]+$/),
  )
  .max(10)
const overrides = z.strictObject({
  title: z.string().trim().max(100).optional(),
  body: z.string().max(100000).optional(),
  tags: tags.optional(),
  category: z.string().max(32).optional(),
  summary: z.string().trim().max(120).optional(),
  biliCategory: z.string().max(32).optional(),
  biliCover: z.number().int().min(1).max(5).optional(),
})
const schema = z.strictObject({
  kind: contentKind,
  title: z.string().trim().max(100).default(''),
  body: z.string().max(100000).default(''),
  tags: tags.default([]),
  media: z.array(z.uuid()).max(9).default([]),
  platforms: z.array(platform).max(catalog.length).default([]),
  original: z.boolean().default(false),
  category: z.string().max(32).default(''),
  biliDeclaration: z.string().max(32).optional(),
  biliCategory: z.string().max(32).optional(),
  brief: z.string().max(5000).optional(),
  variants: z.partialRecord(platform, overrides).optional(),
})
function draft(body: unknown): Draft {
  const d = schema.parse(body)
  for (const group of [d.media, d.platforms, d.tags]) {
    if (new Set(group).size !== group.length) throw new Problem('平台、素材和标签均不可重复')
  }
  for (const id of d.platforms)
    if (!supports(id, d.kind)) throw new Problem('该平台不支持当前类型 ' + id)
  for (const id of Object.keys(d.variants ?? {}) as Platform[]) {
    if (!d.platforms.includes(id)) throw new Problem('独立文案包含未选择的平台 ' + id)
    const invalid = variantErrors(specFor(id, d.kind), d.variants![id]!)
    if (invalid.length) throw new Problem(invalid.join('，'))
  }
  return d
}
const videoLimit = 2 * 1024 ** 3,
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
export function server(
  dir: string,
  port: number,
  driver: Driver = new BrowserDriver(),
  generator?: Generator,
) {
  const mediaDir = join(dir, 'media')
  mkdirSync(mediaDir, { recursive: true, mode: 0o700 })
  const path = join(dir, 'api-token')
  if (!existsSync(path))
    writeFileSync(path, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' })
  const token = readFileSync(path, 'utf8').trim()
  if (!/^[a-f0-9]{64}$/.test(token)) throw Error('API token invalid')
  const store = new Store(dir),
    queue = new Queue(store, driver)
  const app = Fastify({ logger: false, bodyLimit: 4 * 1024 * 1024 })
  app.register(multipart, { limits: { fileSize: videoLimit, files: 1, fields: 0 } })
  app.addHook('onRequest', async (req, rep) => {
    rep
      .header('Cache-Control', 'no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .header(
        'Content-Security-Policy',
        "default-src 'self'; img-src 'self' blob:; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      )
    const host = req.headers.host
    if (host !== '127.0.0.1:' + port && host !== 'localhost:' + port)
      throw new Problem('仅限本机访问', 403)
    if (req.headers.origin && req.headers.origin !== 'http://' + host)
      throw new Problem('跨站访问被拒绝', 403)
    if (req.routeOptions.url?.startsWith('/api/')) {
      const web = req.headers['x-easy-geo'] === 'web' && req.headers['sec-fetch-site'] === 'same-origin'
      if (!web && req.headers.authorization !== 'Bearer ' + token)
        throw new Problem('需要本地 API 令牌', 401)
    }
  })
  app.setErrorHandler((e: Error & { statusCode?: number }, req, rep) => {
    if (e instanceof z.ZodError) {
      const issue = e.issues[0]
      return rep.code(400).send({ error: '参数不正确：' + issue.path.join('.') + ' ' + issue.message })
    }
    if (e instanceof Problem) return rep.code(e.statusCode).send({ error: e.message })
    if (e.statusCode && e.statusCode < 500)
      return rep
        .code(e.statusCode)
        .send({ error: e.statusCode === 413 ? '文件或请求过大' : '请求格式不正确' })
    console.error('服务异常', req.method, req.routeOptions.url, e.name)
    return rep.code(500).send({ error: '本地服务异常，请检查磁盘和服务日志' })
  })
  const types: Record<string, string> = {
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.html': 'text/html',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
  }
  for (const file of [
    'index.html',
    'app.js',
    'app.css',
    'logo.svg',
    ...catalog.map((p) => 'icons/' + p.icon),
  ]) {
    app.get(file === 'index.html' ? '/' : '/' + file, async (_, rep) =>
      rep.type(types[extname(file)]).send(readFileSync(join('dist', file))),
    )
  }
  app.get('/api/options', async (req) => {
    const { kind, platform: id } = z
      .strictObject({ kind: contentKind.optional(), platform: platform.optional() })
      .parse(req.query)
    const specs = catalog
      .filter((s) => !id || s.id === id)
      .flatMap((s) => s.kinds.filter((k) => !kind || k === kind).map((k) => specFor(s.id, k)))
    if (!specs.length) throw new Problem('没有符合条件的平台与内容类型')
    return {
      specs,
      usage:
        'owner 为 ai 的字段可由模型生成，setting 是可选设置，二者写入 variants[平台ID]。user 字段需用户提供，放在请求顶层。unmanaged 为未自动操作的站点选项。',
    }
  })
  let generating = false
  app.post('/api/ai/generate', async (req) => {
    const d = draft(req.body)
    const { platform: id } = z.strictObject({ platform: platform.optional() }).parse(req.query)
    if (generating) throw new Problem('本机正在生成其他文案，请稍后重试', 409)
    generating = true
    try {
      const result = await generateVariants(d, id ? [id] : d.platforms, generator)
      const checked = draft(result.draft)
      return { ...result, draft: checked, errors: validate(checked) }
    } finally {
      generating = false
    }
  })
  app.get('/api/platforms', async () => ({ platforms: catalog, accounts: store.accounts() }))
  app.post<{ Params: { id: string } }>('/api/platforms/:id/login', async (req, rep) => {
    queue.login(platform.parse(req.params.id))
    return rep.code(202).send({ accounts: store.accounts() })
  })
  app.post<{ Params: { id: string } }>('/api/platforms/:id/verify', async (req) =>
    queue.verify(platform.parse(req.params.id)),
  )
  app.delete<{ Params: { id: string } }>('/api/platforms/:id', async (req) => {
    queue.logout(platform.parse(req.params.id))
    return { accounts: store.accounts() }
  })
  app.post('/api/media', async (req, rep) => {
    const item = await req.file()
    if (!item) throw new Problem('请选择文件')
    const ext = extname(item.filename).toLowerCase()
    if (!['.mp4', '.mov', '.jpg', '.png', '.jpeg'].includes(ext)) {
      item.file.resume()
      throw new Problem('请上传 MP4、MOV、JPG 或 PNG')
    }
    const id = randomUUID(),
      target = join(mediaDir, id + ext),
      video = ext === '.mp4' || ext === '.mov'
    const out = createWriteStream(target, { flags: 'wx', mode: 0o600 })
    try {
      await pipeline(item.file, out)
      if (item.file.truncated || (!video && out.bytesWritten > photoLimit))
        throw new Problem('视频上限 2 GB，图片上限 20 MB', 413)
      if (!(await verify(target, ext))) throw new Problem('文件格式与扩展名不符')
      const media: Media = {
        id,
        kind: video ? 'video' : 'photo',
        size: out.bytesWritten,
        name: item.filename.slice(0, 200),
      }
      store.addMedia(media, ext)
      return rep.code(201).send(media)
    } catch (e) {
      await unlink(target).catch(() => {})
      throw e
    }
  })
  app.get('/api/drafts', async () => {
    const drafts = store.drafts()
    return { drafts, media: store.media(drafts.flatMap((d) => d.media)) }
  })
  app.put('/api/drafts', async (req) => {
    const d = draft(req.body)
    if (store.media(d.media).length !== d.media.length) throw new Problem('部分素材不存在')
    store.save(d)
    return d
  })
  function validate(d: Draft) {
    return issues(
      d,
      store.accounts(),
      store.media(d.media).filter((m) => existsSync(store.file(m.id))),
    )
  }
  app.post('/api/check', async (req) => {
    const d = draft(req.body),
      errors = validate(d)
    return {
      ok: !errors.length,
      errors,
      platforms: d.platforms,
      previews: Object.fromEntries(d.platforms.map((p) => [p, resolved(d, p)])),
    }
  })
  app.post('/api/jobs', async (req, rep) => {
    const key = z
      .string()
      .min(8)
      .max(128)
      .regex(/^[a-zA-Z0-9_-]+$/)
      .parse(req.headers['idempotency-key'])
    const d = draft(req.body)
    const old = store.existing(key, d)
    if (old) return old
    const errors = validate(d)
    if (errors.length) throw new Problem(errors.join('，'))
    const job = store.create(key, d)
    queue.pump()
    return rep.code(202).send(job)
  })
  app.get('/api/jobs', async (req) => {
    const { limit, offset } = z
      .object({
        limit: z.coerce.number().int().min(1).max(100).default(50),
        offset: z.coerce.number().int().min(0).default(0),
      })
      .parse(req.query)
    return store.history(limit, offset)
  })
  app.get<{ Params: { id: string } }>('/api/jobs/:id', async (req) =>
    store.job(z.uuid().parse(req.params.id)),
  )
  app.post<{ Params: { id: string; platform: string } }>(
    '/api/jobs/:id/retry/:platform',
    async (req) => {
      const job = store.retry(z.uuid().parse(req.params.id), platform.parse(req.params.platform))
      queue.pump()
      return job
    },
  )
  app.post<{ Params: { id: string } }>('/api/jobs/:id/cancel', async (req) =>
    store.cancel(z.uuid().parse(req.params.id)),
  )
  app.addHook('onClose', async () => {
    await queue.stop()
    store.db.close()
  })
  return {
    app,
    store,
    queue,
    start() {
      store.recover()
      queue.pump()
    },
  }
}
