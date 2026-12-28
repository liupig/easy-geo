import { openAsBlob, existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join, extname } from 'node:path'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { seal } from '../session.ts'
import type { Store } from '../store.ts'
import { digest, uid, row, rows } from '../workspace/db.ts'
import { Problem } from '../workspace/errors.ts'
import { type Draft, caption, specFor, resolved } from '../shared.ts'
import { canonicalLink } from '../workspace/ledger.ts'
import { OAuth, identity, pageToken, blueskyLogin } from './auth.ts'
import { YouTubeLogin } from './youtube-login.ts'
import { reopenStudioDraft } from './youtube-receipt.ts'
import { XLogin, waitForX, xStatus, verifyXReceipt } from './x-web.ts'
import { StudioSignInRequired } from './web-sites.ts'
import { WebLogin } from './browser.ts'
import { EditorReviews } from './review.ts'
import { destinations } from './targets.ts'
import {
  type Network,
  networks,
  youtubeFormat,
  type DirectDraft,
  type DirectResult,
  type Connection,
  type Identity,
  useBrowser,
  webSupported,
  loginMethod,
  formats,
  type Format,
} from './catalog.ts'
import { draftSchema, validateDirect } from './validate.ts'
import {
  Http,
  Rejected,
  instance,
  type Auth,
  type Context,
  type FilePart,
  type Outcome,
} from './http.ts'
import { mastodon, bluesky, postX } from './social.ts'
import { facebook, containerPost } from './meta.ts'
import { googleBusiness, linkedin, pinterest } from './business.ts'
import { youtube, tiktok, inspectVideo, queryStatus } from './video.ts'

const platform = z.enum(networks)
const params = z.object({ p: platform })
const target = z.string().trim().min(1).max(160).optional()
const key = z.string().regex(/^[\w-]{8,128}$/)
const connect = z.strictObject({
  token: z
    .string()
    .min(1)
    .max(16384)
    .regex(/^[!-~]+$/),
  target,
  identifier: z.string().trim().min(1).max(256).optional(),
})
const request = z.strictObject({
  generation: z.uuid(),
  draft: draftSchema,
  confirmXWebPost: z.literal(true).optional(),
})
const err = (e: unknown) =>
  e instanceof Problem ? e.message : '无法完成操作，请检查网络、文件及平台权限'
type Stored = { slot: string; generation: string; session: string; info: string }
type Entry = { id: string; signature: string; slot: string; owner: string; result: string }
export type DirectOptions = {
  net?: Http
  protect?: typeof seal
  browser?: Pick<WebLogin, 'login' | 'post' | 'verify' | 'close'>
  studio?: YouTubeLogin
  xLogin?: XLogin
  probe?: typeof inspectVideo
}

export async function dispatch(
  p: Network,
  c: Context,
  browser: Pick<WebLogin, 'post'>,
  mode: Connection['mode'] = useBrowser(p, c.d.format) ? 'browser' : 'api',
): Promise<Outcome> {
  if (mode === 'browser') {
    if (!webSupported(p)) throw new Problem('该平台仅支持官方授权')
    return browser.post(p, c)
  }
  if (useBrowser(p, c.d.format)) throw new Problem('请先登录官网')
  switch (p) {
    case 'youtube':
      return youtube(c)
    case 'tiktok':
      return tiktok(c)
    case 'instagram':
      return containerPost(c, true)
    case 'facebook':
      return facebook(c)
    case 'x':
      return postX(c)
    case 'threads':
      return containerPost(c, false)
    case 'linkedin':
      return linkedin(c)
    case 'pinterest':
      return pinterest(c)
    case 'bluesky':
      return bluesky(c)
    case 'mastodon':
      return mastodon(c)
    case 'googlebusiness':
      return googleBusiness(c)
    case 'substack':
      throw new Problem('请先登录官网')
  }
}
const slotOf = (p: Network, browser = false) => p + (browser ? ':browser' : ':api')
export function directRoutes(
  app: FastifyInstance,
  store: Store,
  port: number,
  options: DirectOptions = {},
) {
  const { db } = store,
    net = options.net ?? new Http(),
    protect = options.protect ?? seal,
    profiles = {
      youtube: options.browser ? undefined : (options.studio ?? new YouTubeLogin(store.dir)),
      x: options.browser ? undefined : (options.xLogin ?? new XLogin(store.dir)),
    },
    browser = options.browser ?? new WebLogin(undefined, profiles.youtube, profiles.x)
  const profileFor = (p: Network) => (p === 'youtube' || p === 'x' ? profiles[p] : undefined)
  const oauth = new OAuth(net, port),
    busy = new Set<string>()
  const choices = new Map<
    Network,
    { request: string; accounts: Identity[]; session: string; expires: number }
  >()
  const candidates = (p: Network, mode: Connection['mode']) =>
    rows<Stored>(
      db,
      "SELECT * FROM direct_connections WHERE json_extract(info,'$.network')=? AND json_extract(info,'$.mode')=? ORDER BY rowid",
      p,
      mode,
    )
  function selectSlot(p: Network, mode: Connection['mode'], generation?: string) {
    const list = candidates(p, mode)
    if (!generation && list.length > 1) throw new Problem('该平台有多个账号，请指定发布身份', 409)
    const found = generation ? list.find((c) => c.generation === generation) : list[0]
    if (generation && !found) throw new Problem('授权未连接或已更新，请重新核对账号', 409)
    return found?.slot ?? slotOf(p, mode === 'browser')
  }
  function preferredSlot(p: Network, f: Format, generation?: string) {
    if (!useBrowser(p, f)) {
      const api = candidates(p, 'api')
      if (generation ? api.some((a) => a.generation === generation) : api.length)
        return selectSlot(p, 'api', generation)
    }
    return selectSlot(p, 'browser', generation)
  }
  db.exec(`CREATE TABLE IF NOT EXISTS direct_connections(slot TEXT PRIMARY KEY,generation TEXT NOT NULL,session TEXT NOT NULL,info TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS direct_preferences(name TEXT PRIMARY KEY,value INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS direct_results(id TEXT PRIMARY KEY,signature TEXT NOT NULL,slot TEXT NOT NULL,owner TEXT NOT NULL,result TEXT NOT NULL,updated INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS direct_recent ON direct_results(updated DESC);`)
  const reviews = new EditorReviews()
  const locked = process.env.EASY_GEO_BACKGROUND_ONLY === '1'
  const backgroundOnly = () =>
    locked ||
    db.prepare("SELECT value FROM direct_preferences WHERE name='background'").get()?.value === 1
  const checkExecution = (p: Network, mode: Connection['mode'], confirmXWebPost = false) => {
    if (backgroundOnly() && mode === 'browser' && p !== 'substack' && !(p === 'x' && confirmXWebPost))
      throw new Problem(
        '当前仅允许自动完成的投稿。此通道需在工作台确认，请改用自动提交或在平台账号页调整设置。',
        409,
      )
  }
  app.put('/api/direct/preferences', (req) => {
    const { background } = z.strictObject({ background: z.boolean() }).parse(req.body)
    if (locked && !background) throw new Problem('部署配置只允许后台投稿', 409)
    db.prepare("INSERT OR REPLACE INTO direct_preferences(name,value) VALUES('background',?)").run(
      +background,
    )
    return { backgroundOnly: backgroundOnly() }
  })
  function save(r: DirectResult) {
    r.updated = Date.now()
    db.prepare('UPDATE direct_results SET result=?,updated=? WHERE id=?').run(
      JSON.stringify(r),
      r.updated,
      r.id,
    )
  }
  function recover() {
    for (const e of rows<Entry>(
      db,
      "SELECT * FROM direct_results WHERE json_extract(result,'$.state') IN ('preparing','sending')",
    )) {
      const r: DirectResult = JSON.parse(e.result)
      r.state =
        r.state === 'preparing'
          ? 'failed'
          : r.ids.length && r.format === 'thread'
            ? 'partial'
            : 'unknown'
      r.message = r.state === 'failed' ? '服务中断，未进入最终提交' : '服务在提交期间中断，请核实原账号'
      save(r)
    }
  }
  const load = (slot: string) => row<Stored>(db, 'SELECT * FROM direct_connections WHERE slot=?', slot)
  const find = (id: string) => row<Entry>(db, 'SELECT * FROM direct_results WHERE id=?', id)
  const exclusive = async <T>(slot: string, fn: () => Promise<T>) => {
    if (busy.has(slot)) throw new Problem('该账号正在操作中', 409)
    busy.add(slot)
    try {
      return await fn()
    } finally {
      busy.delete(slot)
    }
  }
  async function bind(p: Network, auth: Auth, account?: Identity) {
    const base = slotOf(p, !!account)
    if (p === 'mastodon') auth.origin = instance()
    const info: Connection = {
      network: p,
      mode: account ? 'browser' : 'api',
      generation: uid(),
      identity: account ?? (await identity(net, p, auth)),
    }
    const session = await protect(JSON.stringify(auth))
    // Check and insert synchronously after all awaits. A login never replaces an existing identity.
    if (candidates(p, info.mode).some((row) => JSON.parse(row.info).identity.id === info.identity.id))
      throw new Problem('此身份已连接，请选择另一个账号', 409)
    const slot = load(base) ? base + ':' + info.generation : base
    db.prepare('INSERT INTO direct_connections VALUES(?,?,?,?)').run(
      slot,
      info.generation,
      session,
      JSON.stringify(info),
    )
    return info
  }
  async function restore(stored: Stored) {
    const info: Connection = JSON.parse(stored.info),
      p = info.network
    let auth: Auth
    try {
      auth = JSON.parse(await protect(stored.session, true))
    } catch {
      throw new Problem('无法读取本机授权，请重新登录')
    }
    if (info.mode === 'api') {
      const previous = auth
      auth = await oauth.refresh(p, auth)
      // Save rotated refresh tokens even if the following profile lookup times out.
      if (auth !== previous)
        db.prepare('UPDATE direct_connections SET session=? WHERE slot=? AND generation=?').run(
          await protect(JSON.stringify(auth)),
          stored.slot,
          stored.generation,
        )
      const current = await identity(net, p, auth)
      if (current.id !== info.identity.id) throw new Problem('当前平台身份已变化，请重新授权', 409)
      info.identity = current
      db.prepare('UPDATE direct_connections SET info=? WHERE slot=? AND generation=?').run(
        JSON.stringify(info),
        stored.slot,
        stored.generation,
      )
    }
    return { info, auth }
  }
  function connected(slot: string, gen?: string) {
    const result = load(slot)
    if (!result || (gen && result.generation !== gen))
      throw new Problem('授权未连接或已更新，请重新核对账号', 409)
    return result
  }
  function studioHealth(stored: Stored, needsLogin: boolean, message?: string) {
    const studio = profileFor(JSON.parse(stored.info).network)
    if (!studio) return
    const info: Connection = JSON.parse(stored.info)
    if (needsLogin) info.needsLogin = true
    else delete info.needsLogin
    db.prepare('UPDATE direct_connections SET info=? WHERE slot=? AND generation=?').run(
      JSON.stringify(info),
      stored.slot,
      stored.generation,
    )
    studio.progress = needsLogin
      ? { phase: 'error', message: message || '请重新登录原 ' + studio.label + ' 账号。' }
      : undefined
  }
  const reconnecting = new Map<Network, string>()
  function studioStatus(p: 'youtube' | 'x') {
    const studio = profiles[p]
    if (
      studio?.status &&
      (studio.status.canRetry || studio.status.phase !== 'error') &&
      !reconnecting.has(p)
    )
      return studio.status
    const bound = candidates(p, 'browser').find((v) =>
      reconnecting.has(p) ? v.generation === reconnecting.get(p) : JSON.parse(v.info).needsLogin,
    )
    if (!bound) return studio?.status
    const progress =
      studio?.status ??
      (JSON.parse(bound.info).needsLogin
        ? {
            phase: 'error',
            message:
              p === 'x'
                ? 'X 登录已失效，请在原窗口重新登录。'
                : 'YouTube 登录已失效。请在原窗口登录并核对频道。',
          }
        : undefined)
    if (progress)
      return {
        ...progress,
        generation: bound.generation,
        reconnect: true,
        canRetry: progress.phase === 'error',
      }
  }
  app.get('/api/direct', async () => ({
    editors: reviews.list(),
    backgroundOnly: backgroundOnly(),
    backgroundLocked: locked,
    connections: rows<{ info: string }>(db, 'SELECT info FROM direct_connections').map((r) =>
      JSON.parse(r.info),
    ),
    results: rows<{ result: string }>(
      db,
      'SELECT result FROM direct_results ORDER BY updated DESC LIMIT 50',
    ).map((r) => JSON.parse(r.result)),
    oauth: oauth.available(),
    youtubeLogin: studioStatus('youtube'),
    xLogin: studioStatus('x'),
    instance: instance(),
    choices: Object.fromEntries(
      [...choices]
        .filter(([, x]) => x.expires > Date.now())
        .map(([p, { request, accounts }]) => [p, { request, accounts }]),
    ),
  }))
  app.post('/api/direct/results/:id/editor', async (req) => {
    if (req.headers['x-easy-geo'] !== 'web' || req.headers['sec-fetch-site'] !== 'same-origin')
      throw new Problem('只能在本机工作台操作官网编辑器', 403)
    return reviews.handle(key.parse((req.params as {id:string}).id), req.body)
  })
  app.get('/api/direct/results/:id', async (req) => {
    const r = find(key.parse((req.params as { id: string }).id))
    if (!r) throw new Problem('没有找到直连发布记录', 404)
    return JSON.parse(r.result)
  })
  app.post('/api/direct/:p/authorize', async (req) => {
    const { p } = params.parse(req.params)
    const v = z
      .strictObject({
        target,
        app: z
          .strictObject({
            id: z.string().trim().min(1).max(512),
            secret: z.string().trim().max(2048).default(''),
            redirect: z
              .url()
              .max(2048)
              .refine((value) => {
                const u = new URL(value)
                return u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash
              }, '请使用自己的 HTTPS 回调地址，或留空使用本机回调')
              .optional(),
          })
          .optional(),
      })
      .parse(req.body)
    return oauth.start(p, v.target, v.app)
  })
  async function attach(p: Network, auth: Auth) {
    const info = await bind(p, p === 'facebook' ? await pageToken(net, auth) : auth)
    choices.delete(p)
    return info
  }
  async function finish(p: Network, query: unknown, redirect?: URL) {
    const response = z
      .object({ state: z.string().min(16).max(128), error: z.string().optional() })
      .parse(query)
    if (response.error) {
      oauth.decline(p, response.state)
      throw new Problem('已取消授权，未连接账号')
    }
    const { state, code } = z
      .object({ state: z.string().min(16).max(128), code: z.string().min(1).max(4096) })
      .parse(query)
    return exclusive(slotOf(p), async () => {
      const a = await oauth.finish(p, code, state, redirect ?? new URL(oauth.redirect(p)))
      const accounts = await destinations(net, p, a)
      if (accounts && accounts.length > 1) {
        const request = uid()
        choices.set(p, {
          request,
          accounts,
          session: await protect(JSON.stringify(a)),
          expires: Date.now() + 600000,
        })
        setTimeout(() => {
          if (choices.get(p)?.request === request) choices.delete(p)
        }, 600000).unref()
        return { request, accounts }
      }
      return attach(p, { ...a, target: accounts?.[0]?.id ?? a.target })
    })
  }
  app.post('/api/direct/:p/choose', async (req) => {
    const { p } = params.parse(req.params)
    const { request, index } = z
      .strictObject({ request: z.uuid(), index: z.number().int().nonnegative() })
      .parse(req.body)
    return exclusive(slotOf(p), async () => {
      const selected = choices.get(p)
      if (
        !selected ||
        selected.request !== request ||
        selected.expires <= Date.now() ||
        !selected.accounts[index]
      )
        throw new Problem('这个登录请求已过期，请重新登录', 409)
      const a: Auth = JSON.parse(await protect(selected.session, true))
      return attach(p, { ...a, target: selected.accounts[index].id })
    })
  })
  app.get('/direct/complete.js', async (_, rep) =>
    rep.type('text/javascript').send("history.replaceState(null,'','/direct/complete');window.close()"),
  )
  app.get('/direct/callback/:p', async (req, rep) => {
    rep.header('Referrer-Policy', 'no-referrer')
    try {
      const result = await finish(params.parse(req.params).p, req.query)
      const text =
        'accounts' in result ? '请返回 Easy GEO 选择发布身份。' : '已登录 Easy GEO，可关闭此页。'
      return rep
        .type('text/html; charset=utf-8')
        .send(
          '<!doctype html><meta charset="utf-8"><title>Easy GEO</title><p>' +
            text +
            '</p><script src="/direct/complete.js"></script>',
        )
    } catch (e) {
      return rep
        .code(400)
        .type('text/plain; charset=utf-8')
        .send('授权未完成。' + err(e))
    }
  })
  app.post('/api/direct/:p/callback', async (req) => {
    const redirect = new URL(z.strictObject({ url: z.url().max(8192) }).parse(req.body).url)
    return finish(params.parse(req.params).p, Object.fromEntries(redirect.searchParams), redirect)
  })
  app.post('/api/direct/:p/connect', async (req) => {
    const { p } = params.parse(req.params)
    const v = connect.parse(req.body)
    if (p === 'substack') throw new Problem('请登录官网')
    return exclusive(slotOf(p), async () => {
      if (p === 'bluesky' && !v.identifier) throw new Problem('需要 Bluesky 用户名及应用专用密码')
      const a =
        p === 'bluesky'
          ? await blueskyLogin(net, v.identifier!, v.token)
          : { token: v.token, target: v.target }
      return bind(p, a)
    })
  })
  async function signInWeb(p: Network, checkOnly = false) {
    if (!webSupported(p)) throw new Problem('请使用官方 API 授权')
    const studio = profileFor(p)
    return exclusive(slotOf(p, true), async () => {
      if (reconnecting.has(p)) throw new Problem('正在重新登录，请稍后再试', 409)
      try {
        const { state, account } = await (studio ? studio.login(checkOnly) : browser.login(p))
        const connection = await bind(p, { token: state }, account)
        if (studio) await studio.complete(state)
        return connection
      } catch (e) {
        if (studio) studio.progress = { phase: 'error', message: err(e) }
        throw e
      }
    })
  }
  app.delete('/api/direct/:p/pending', async (req) => {
    const { p } = params.parse(req.params)
    const studio = profileFor(p)
    return exclusive(slotOf(p, true), async () => {
      if (!studio || !studio.status?.canRetry || reconnecting.has(p))
        throw new Problem('没有待核对的登录资料', 409)
      await studio.discard()
      return { ok: true }
    })
  })
  app.post('/api/direct/:p/browser', async (req) => signInWeb(params.parse(req.params).p))
  app.post('/api/direct/:p/reconnect', async (req) => {
    const { p } = params.parse(req.params)
    const studio = profileFor(p)
    const { generation, checkOnly } = z
      .strictObject({
        generation: z.uuid(),
        checkOnly: z.boolean().default(false),
      })
      .parse(req.body)
    if (!studio) throw new Problem('此平台不支持专用窗口重连')
    const slot = selectSlot(p, 'browser', generation)
    if (
      reconnecting.has(p) ||
      (studio.status && !studio.status.reconnect && studio.status.phase !== 'error') ||
      studio.status?.canRetry
    )
      throw new Problem('请先完成当前登录或清除待核对的资料', 409)
    const stored = connected(slot, generation)
    if (busy.has(slot)) {
      if (studio.status && studio.status.phase !== 'error') return { method: 'browser', pending: true }
      throw new Problem('该账号正在使用中，请稍后再试', 409)
    }
    reconnecting.set(p, generation)
    studio.progress = checkOnly
      ? studio.checking
      : { phase: 'waiting', message: '正在打开原来的 ' + studio.label + ' 专用窗口…' }
    const task = exclusive(slot, async () => {
      try {
        const { auth, info } = await restore(stored)
        await studio.reconnect(auth.token, info.identity.id, checkOnly)
        studioHealth(stored, false)
      } catch (e) {
        studioHealth(stored, true, err(e))
      } finally {
        reconnecting.delete(p)
      }
    })
    tasks.add(task)
    void task.finally(() => tasks.delete(task)).catch(() => {})
    return { method: 'browser', pending: true }
  })
  app.post('/api/direct/:p/login', async (req) => {
    const { p } = params.parse(req.params)
    const { format, checkOnly, additional } = z
      .strictObject({
        format: z.enum(formats[p] as readonly [Format, ...Format[]]),
        checkOnly: z.literal(true).optional(),
        additional: z.literal(true).optional(),
      })
      .parse(req.body)
    const method = loginMethod(p, format, oauth.available())
    const studio = profileFor(p)
    if (method === 'unavailable') throw new Problem('本站尚未开通该平台的登录服务，请联系管理员', 503)
    if (checkOnly && !(method === 'browser' && studio))
      throw new Problem('仅支持核对待连接的专用浏览器账号')
    if (method === 'browser' && studio) {
      if (candidates(p, 'browser').length && !additional && !checkOnly)
        throw new Problem(studio.label + ' 已登录，请刷新工作台', 409)
      if (!busy.has(slotOf(p, true))) {
        if (checkOnly && !studio.status?.canRetry)
          throw new Problem('没有可核对的登录资料，请先登录。', 409)
        studio.progress = checkOnly
          ? studio.checking
          : { phase: 'waiting', message: '正在启动 ' + studio.label + ' 专用浏览器…' }
        void signInWeb(p, checkOnly).catch((e) => {
          studio.progress = { phase: 'error', message: err(e) }
        })
      }
      return { method, pending: true }
    }
    if (method === 'browser') return { method, connection: await signInWeb(p) }
    return exclusive(slotOf(p), async () => {
      if (candidates(p, 'api').length && !additional) throw new Problem('该账号已登录', 409)
      choices.delete(p)
      const { url } = await oauth.start(
        p,
        process.env['EASY_GEO_' + p.toUpperCase() + '_TARGET']?.trim() || undefined,
      )
      return { method, url }
    })
  })
  app.post('/api/direct/:p/verify', async (req) => {
    const { p } = params.parse(req.params)
    const { mode, generation } = z
      .strictObject({ mode: z.enum(['api', 'browser']).default('api'), generation: z.uuid().optional() })
      .parse(req.body ?? {})
    const slot = selectSlot(p, mode, generation)
    return exclusive(slot, async () => {
      const stored = connected(slot)
      const { info, auth } = await restore(stored)
      if (mode === 'browser' && webSupported(p)) {
        try {
          auth.token = await browser.verify(p, auth.token, info.identity.id)
        } catch (e) {
          if (e instanceof StudioSignInRequired) studioHealth(stored, true, err(e))
          throw e
        }
        if (profileFor(p)) {
          studioHealth(stored, false)
          delete info.needsLogin
        }
        db.prepare('UPDATE direct_connections SET session=? WHERE slot=? AND generation=?').run(
          await protect(JSON.stringify(auth)),
          slot,
          stored.generation,
        )
      }
      return info
    })
  })
  app.delete('/api/direct/:p/:mode', async (req) => {
    const { p, mode } = params.extend({ mode: z.enum(['browser', 'api']) }).parse(req.params),
      slot = selectSlot(
        p,
        mode,
        z.object({ generation: z.uuid().optional() }).parse(req.query).generation,
      )
    return exclusive(slot, async () => {
      if (mode === 'api') {
        oauth.cancel(p)
        choices.delete(p)
      }
      const studio = profileFor(p)
      if (mode === 'browser' && studio) {
        const stored = load(slot)
        if (stored) {
          const { auth } = await restore(stored)
          await studio.release(auth.token)
          await studio.complete(auth.token)
        }
        studio.progress = undefined
      }
      db.prepare('DELETE FROM direct_connections WHERE slot=?').run(slot)
      return { ok: true }
    })
  })
  app.post('/api/direct/document', async (req) => {
    const item = await req.file({ limits: { fileSize: 32 * 1024 * 1024, files: 1 } })
    if (!item) throw new Problem('请上传 PDF 文档')
    const data = await item.toBuffer()
    if (
      item.file.truncated ||
      !item.filename.toLowerCase().endsWith('.pdf') ||
      data.subarray(0, 5).toString() !== '%PDF-' ||
      !data.subarray(-2048).includes('%%EOF')
    )
      throw new Problem('请选择有效的 PDF 文件，最大 32 MB')
    const id = uid()
    await writeFile(join(store.dir, 'media', id + '.pdf'), data, { flag: 'wx' })
    return { id, kind: 'document', name: item.filename.slice(0, 200) }
  })
  async function filesFor(p: Network, d: DirectDraft, account?: Identity) {
    const files: FilePart[] = []
    for (const x of d.assets) {
      if (!x.id) continue
      const pdf = x.kind === 'document',
        m = pdf ? undefined : store.media([x.id])[0]
      const path = pdf ? join(store.dir, 'media', x.id + '.pdf') : store.file(x.id)
      if (!existsSync(path) || (!pdf && m?.kind !== x.kind)) throw new Problem('素材已移除或格式不符')
      const type = (
        {
          '.mov': 'video/quicktime',
          '.mp4': 'video/mp4',
          '.pdf': 'application/pdf',
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
        } as Record<string, string>
      )[extname(path)]
      const file = await openAsBlob(path, { type })
      if (!file.size) throw new Problem('不能发布空文件')
      if (
        p === 'youtube' &&
        x.kind === 'photo' &&
        (file.size > 16 * 1024 ** 2 || !['image/jpeg', 'image/png'].includes(type))
      )
        throw new Problem('YouTube 图片帖请用不超过 16 MB 的 JPG 或 PNG 图片')
      if (x.kind === 'video' && (p === 'youtube' || p === 'tiktok')) {
        const meta = await (options.probe ?? inspectVideo)(path)
        if (p === 'youtube' && d.format === 'short' && (!meta.portrait || meta.duration > 180))
          throw new Problem('Shorts 需为方形或竖屏且时长不超过 180 秒')
        if (
          p === 'tiktok' &&
          !d.inbox &&
          account?.creator &&
          meta.duration > account.creator.max_video_post_duration_sec
        )
          throw new Problem('超过当前 TikTok 账号允许的视频时长')
      }
      if (p === 'bluesky' && x.kind === 'video' && type !== 'video/mp4')
        throw new Problem('Bluesky 视频请使用 MP4')
      files.push({ path, name: m?.name ?? 'document.pdf', file })
    }
    return files
  }
  app.post('/api/direct/:p/check', async (req) => {
    const { p } = params.parse(req.params),
      d = draftSchema.parse(req.body)
    const generation = z.object({ generation: z.uuid().optional() }).parse(req.query).generation
    const slot = preferredSlot(p, d.format, generation),
      stored = load(slot)
    const info: Connection | undefined = stored ? JSON.parse(stored.info) : undefined
    validateDirect(
      p,
      d,
      info?.identity,
      info ? info.mode === 'browser' : loginMethod(p, d.format, oauth.available()) === 'browser',
    )
    await filesFor(p, d, info?.identity)
    return {
      ok: true,
      connected: !!info && !info.needsLogin,
      identity: info?.identity,
      generation: info?.needsLogin ? undefined : info?.generation,
    }
  })
  app.post('/api/direct/:p/publish', async (req, rep) => {
    const { p } = params.parse(req.params),
      { generation, draft: d, confirmXWebPost } = request.parse(req.body)
    const run = submitDirect(
      p,
      d,
      generation,
      key.parse(req.headers['idempotency-key']),
      req.headers['x-confirm-repeat'] === 'yes',
      undefined,
      confirmXWebPost,
    )
    return run.existing ? run.result : rep.code(202).send({ ...run.result })
  })
  function submitDirect(
    p: Network,
    d: DirectDraft,
    generation: string,
    id: string,
    repeat: boolean,
    onWebBegin?: () => void,
    confirmXWebPost = false,
  ) {
    const signature = digest([p, generation, d]),
      existing = find(id)
    if (existing) {
      if (existing.signature !== signature) throw new Problem('请求编号已用于另一条稿件', 409)
      return { result: JSON.parse(existing.result) as DirectResult, existing: true, task: undefined }
    }
    const slot = onWebBegin
      ? selectSlot('youtube', 'browser', generation)
      : preferredSlot(p, d.format, generation)
    if (confirmXWebPost && !(p === 'x' && slot.startsWith('x:browser')))
      throw new Problem('该确认仅适用于 X 官网单稿投稿。')
    const stored = connected(slot, generation),
      info: Connection = JSON.parse(stored.info)
    if (info.needsLogin)
      throw new Problem(p === 'x' ? '请先重新登录原 X 账号' : '请先重新登录原 YouTube 频道', 409)
    checkExecution(p, info.mode, confirmXWebPost)
    validateDirect(p, d, info.identity, info.mode === 'browser')
    if (busy.has(slot)) throw new Problem('该账号正在操作中，请稍后再提交', 409)
    const duplicate = row<Entry>(
      db,
      "SELECT * FROM direct_results WHERE signature=? AND updated>? AND json_extract(result,'$.state') NOT IN ('failed','rejected')",
      signature,
      Date.now() - 86400000,
    )
    if (duplicate && !repeat) throw new Problem('24 小时内有相同直连稿件，请先核对历史记录', 409)
    const r: DirectResult = {
      id,
      network: p,
      format: d.format,
      label: info.identity.label,
      state: 'preparing',
      ids: [],
      message: '正在验证原账号和素材',
      updated: Date.now(),
    }
    db.prepare('INSERT INTO direct_results VALUES(?,?,?,?,?,?)').run(
      id,
      signature,
      slot,
      info.identity.id,
      JSON.stringify(r),
      r.updated,
    )
    const task = exclusive(slot, async () => {
      let committed = false
      try {
        const { auth, info: fresh } = await restore(stored)
        validateDirect(p, d, fresh.identity, fresh.mode === 'browser')
        const files = await filesFor(p, d, fresh.identity)
        const result = await dispatch(
          p,
          {
            auth,
            net,
            files,
            d,
            account: fresh.identity,
            key: id,
            confirmXWebPost,
            present(page, clicked) {
              if (fresh.mode !== 'browser' || !webSupported(p) || confirmXWebPost || p === 'substack')
                throw new Problem('该投稿没有页内确认步骤',409)
              reviews.present(r,p,page,fresh.identity.id, clicked)
            },
            begin() {
              onWebBegin?.()
              committed = true
              r.state = 'sending'
              r.message =
                d.format === 'group'
                  ? '请在工作台核对群组并手动发布'
                  : confirmXWebPost
                    ? '正在向 X 提交并核实原帖，请勿再次发送'
                    : fresh.mode === 'browser' && p !== 'substack'
                      ? '请在工作台的「待你确认」中核对稿件和可见范围'
                      : '已进入平台提交阶段'
              save(r)
            },
            record(remote, url) {
              r.ids.push(remote)
              if (url && !r.url) {
                try {
                  r.url = canonicalLink(url, p)
                } catch {
                  /* Keep the platform ID even without a usable public URL. */
                }
              }
              save(r)
            },
          },
          browser,
          fresh.mode,
        )
        Object.assign(r, result)
      } catch (e) {
        if (e instanceof StudioSignInRequired) studioHealth(stored, true, err(e))
        r.state = !committed
          ? 'failed'
          : r.ids.length && d.format === 'thread'
            ? 'partial'
            : e instanceof Rejected && !r.ids.length
              ? 'rejected'
              : 'unknown'
        r.message =
          err(e) + (r.state === 'partial' || r.state === 'unknown' ? '。请先核实原帖，避免重发' : '')
      }
      reviews.drop(id)
      save(r)
    })
    tasks.add(task)
    void task.finally(() => tasks.delete(task)).catch(() => {})
    return { result: r, existing: false, task }
  }
  function webDraft(input: Draft) {
    checkExecution('youtube', 'browser')
    if (!input.youtubeWeb || !input.platforms.includes('youtube') || input.kind === 'article')
      throw new Problem('请选择 YouTube 网页频道')
    const stored = connected(selectSlot('youtube', 'browser', input.youtubeWeb), input.youtubeWeb)
    if (JSON.parse(stored.info).needsLogin) throw new Problem('请先重新登录原 YouTube 频道', 409)
    const d = resolved(input, 'youtube')
    const out = draftSchema.parse({
      format: youtubeFormat(d),
      title: d.kind === 'video' ? d.title : undefined,
      text: caption(specFor('youtube', d.kind, true), d),
      assets: d.media.map((id) => ({ id, kind: d.kind })),
    })
    validateDirect('youtube', out, undefined, true)
    return out
  }
  app.post('/api/direct/results/:id/sync', async (req) => {
    const e = find(key.parse((req.params as { id: string }).id))
    if (!e) throw new Problem('没有找到记录')
    const r: DirectResult = JSON.parse(e.result)
    if (!['pending', 'drafted', 'unknown'].includes(r.state) || !r.ids.length)
      throw new Problem('没有需要复核的任务')
    return exclusive(e.slot, async () => {
      const { auth, info } = await restore(connected(e.slot))
      if (info.identity.id !== e.owner) throw new Problem('请连接提交时的账号')
      Object.assign(r, await queryStatus(net, r.network, auth.token, r.ids[0], info.identity))
      save(r)
      return r
    })
  })
  // Reattach an interrupted review to its existing Studio draft, never to a
  // fresh upload. The server still requires the original request and channel.
  app.post('/api/direct/results/:id/resume-youtube', async (req, reply) => {
    checkExecution('youtube', 'browser')
    const id = key.parse((req.params as { id: string }).id)
    const { draft, videoId } = z.strictObject({
      draft: draftSchema, videoId: z.string().regex(/^[\w-]{11}$/),
    }).parse(req.body)
    const e = find(id), studio = profiles.youtube
    if (!studio || !e?.slot.startsWith('youtube:browser'))
      throw new Problem('没有可继续的 YouTube 网页投稿', 404)
    const stored = connected(e.slot)
    const r: DirectResult = JSON.parse(e.result)
    if (!['manual', 'unknown'].includes(r.state) || r.ids.length || r.url ||
        !['video', 'short'].includes(r.format) || r.format !== draft.format ||
        e.signature !== digest(['youtube', stored.generation, draft]))
      throw new Problem('只可继续本账号原稿件未完成的上传，请先核对记录', 409)
    if (busy.has(e.slot)) throw new Problem('该账号正在操作中，请稍后再试', 409)
    const task = exclusive(e.slot, async () => {
      try {
        const { auth, info } = await restore(stored)
        if (info.mode !== 'browser' || info.needsLogin || info.identity.id !== e.owner)
          throw new Problem('请先连接投稿时的 YouTube 频道', 409)
        const result = await studio.use(auth.token, async (_, page) =>
          reopenStudioDraft(page, {
            account: info.identity,
            d: draft,
            begin() {
              if (find(id)?.result !== e.result) throw new Problem('记录已更新，请重新核对', 409)
              r.state = 'sending'
              r.message = '请在工作台继续核对原视频草稿和公开范围'
              save(r)
            },
            present(page, clicked) {
              reviews.present(r, 'youtube', page, e.owner, clicked)
            },
            record(remote, url) {
              if (remote !== videoId || !url) throw new Problem('原视频编号已变化，请核实发布记录')
              r.url = canonicalLink(url, 'youtube')
              r.ids = [remote]
              save(r)
            },
          }, videoId),
        )
        Object.assign(r, result)
      } catch (error) {
        if (r.state !== 'sending' && find(id)?.result !== e.result) return
        if (r.state === 'sending') r.state = 'unknown'
        r.message = err(error) + '。请核对原视频，勿重复上传。'
      } finally {
        reviews.drop(id)
      }
      save(r)
    })
    tasks.add(task)
    void task.finally(() => tasks.delete(task)).catch(() => {})
    return reply.code(202).send({ id, message: '正在核对频道和原视频草稿' })
  })
  // Read back an ambiguous X submission without publishing again. The original
  // draft is supplied by the caller and must match the saved request signature.
  app.post('/api/direct/results/:id/verify-x', async (req) => {
    const id = key.parse((req.params as { id: string }).id)
    const { draft, url } = z.strictObject({ draft: draftSchema, url: z.url() }).parse(req.body)
    const x = profiles.x
    if (!x) throw new Problem('没有可核对的 X 网页连接', 409)
    const e = find(id)
    if (!e || !e.slot.startsWith('x:browser')) throw new Problem('没有找到 X 网页投稿记录', 404)
    return exclusive(e.slot, async () => {
      const r: DirectResult = JSON.parse(e.result)
      if (!['unknown', 'manual', 'partial'].includes(r.state))
        throw new Problem('这条 X 投稿无需复核', 409)
      const stored = connected(e.slot)
      const status = xStatus(url, e.owner)
      if (!status || e.signature !== digest(['x', stored.generation, draft]))
        throw new Problem('原帖链接、账号或稿件与提交时不一致', 409)
      const { info, auth } = await restore(stored)
      if (info.identity.id !== e.owner) throw new Problem('请连接投稿时的 X 账号', 409)
      const ids: string[] = []
      const result = await x.use(auth.token, async (_, page) => {
        await waitForX(page, e.owner)
        return verifyXReceipt(
          page,
          {
            account: info.identity,
            d: draft,
            record(remote) {
              ids.push(remote)
            },
          },
          r.updated - 15 * 60_000,
          status,
          r.updated + 30_000,
        )
      })
      if (result.state !== 'accepted' || !ids.includes(status) || r.ids.some((v) => !ids.includes(v)))
        throw new Problem('未能核实原帖，已保留原记录，请勿重发', 409)
      if (find(id)?.result !== e.result) throw new Problem('记录已更新，请刷新后核对', 409)
      r.url = canonicalLink('https://x.com/' + e.owner + '/status/' + ids[0], 'x')
      r.ids = ids
      Object.assign(r, result)
      save(r)
      return r
    })
  })
  app.post('/api/direct/results/:id/proof', async (req) => {
    const e = find(key.parse((req.params as { id: string }).id))
    if (!e) throw new Problem('没有找到记录')
    if (busy.has(e.slot)) throw new Problem('该账号正在核对投稿，请稍后再试', 409)
    const r: DirectResult = JSON.parse(e.result)
    if (!['manual', 'unknown', 'partial'].includes(r.state)) throw new Problem('当前状态不允许补录')
    r.url = canonicalLink(z.strictObject({ url: z.url() }).parse(req.body).url, r.network)
    r.message = '已人工登记链接，未经平台回执验证'
    save(r)
    return r
  })
  const tasks = new Set<Promise<void>>()
  return {
    recover,
    webYouTube: {
      async check(input: Draft) {
        await filesFor('youtube', webDraft(input))
      },
      async post(input: Draft, id: string, begin: () => void) {
        const run = submitDirect('youtube', webDraft(input), input.youtubeWeb!, id, false, begin)
        await run.task
        return run.result
      },
    },
    close: async () => {
      await browser.close()
      await Promise.allSettled([...tasks])
    },
  }
}
