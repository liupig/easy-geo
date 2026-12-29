import Fastify from 'fastify'
import multipart from '@fastify/multipart'
import { fileURLToPath } from 'node:url'
import { join, extname } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { workspace } from './workspace/index.ts'
import { baiduRoutes, type BaiduOptions } from './baidu/routes.ts'
import { directRoutes, type DirectOptions } from './direct/routes.ts'
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { catalog } from './shared.ts'
import { draft, validator } from './workspace/draft.ts'
import { videoLimit, uploadRoutes } from './workspace/uploads.ts'
import { jobRoutes } from './workspace/jobs.ts'
import { platformRoutes } from './workspace/platform-routes.ts'
import { Problem, Store } from './store.ts'
import { BrowserDriver, type Driver } from './browser.ts'
import { Queue } from './queue.ts'
import type { BufferClient } from './buffer.ts'
import { Expired, StepError } from './platforms/tools.ts'

export function server(
  dir: string,
  port: number,
  driver: Driver = new BrowserDriver(),
  buffer?: BufferClient,
  direct?: DirectOptions,
  baidu?: BaiduOptions,
) {
  const mediaDir = join(dir, 'media')
  mkdirSync(mediaDir, { recursive: true, mode: 0o700 })
  const path = join(dir, 'api-token')
  if (!existsSync(path))
    writeFileSync(path, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' })
  const token = readFileSync(path, 'utf8').trim()
  if (!/^[a-f0-9]{64}$/.test(token)) throw Error('API token invalid')
  const store = new Store(dir),
    queue = new Queue(store, driver, buffer)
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
      const web =
        !req.routeOptions.url.startsWith('/api/baidu/local/') &&
        req.headers['x-easy-geo'] === 'web' &&
        req.headers['sec-fetch-site'] === 'same-origin'
      if (!web && req.headers.authorization !== 'Bearer ' + token)
        throw new Problem('需要本地 API 令牌', 401)
    }
  })
  app.get('/api/verification/douyin', async (_, rep) => {
    const pixels = await driver.verificationImage?.()
    if (!pixels) return rep.code(204).send()
    return rep.type('image/png').send(pixels)
  })
  app.setErrorHandler((e: Error & { statusCode?: number }, req, rep) => {
    if (e instanceof z.ZodError) {
      const issue = e.issues[0]
      return rep.code(400).send({ error: '参数不正确：' + issue.path.join('.') + ' ' + issue.message })
    }
    if (e instanceof Problem) return rep.code(e.statusCode).send({ error: e.message })
    if (e instanceof Expired || e instanceof StepError) return rep.code(422).send({ error: e.message })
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
  app.get('/api/integration', () => ({
    node: process.execPath,
    skill: fileURLToPath(new URL('../skills/easy-geo/', import.meta.url)),
    script: fileURLToPath(new URL('../skills/easy-geo/scripts/geo.mjs', import.meta.url)),
  }))
  const ctx = { app, store, queue, draft, validate: validator(store) }
  uploadRoutes(ctx, mediaDir)
  baiduRoutes(ctx, port, baidu)
  jobRoutes(ctx)
  platformRoutes(ctx)
  const directService = directRoutes(app, store, port, direct)
  queue.webYouTube = directService.webYouTube
  const workers = workspace(ctx)
  app.addHook('onClose', async () => {
    await directService.close()
    await workers.close()
    await queue.stop()
    store.db.close()
  })
  return {
    app,
    store,
    queue,
    workers,
    start() {
      store.recover()
      directService.recover()
      workers.start()
      queue.pump()
    },
  }
}
