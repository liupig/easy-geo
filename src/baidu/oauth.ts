import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { seal } from '../session.ts'
import type { Context } from '../workspace/context.ts'
import { Problem } from '../workspace/errors.ts'
import { pageSize, validName, type Listing } from './files.ts'
import { baiduConsentMessage } from './consent.ts'

const callback = '/baidu/oauth/callback'
const prefix = 'easy-geo/baidu-directory/v1:'
const key = z
  .string()
  .trim()
  .min(1)
  .max(512)
  .regex(/^[!-~]+$/)
const client = z.strictObject({ appKey: key, secretKey: key })
const absolute = (path: string) =>
  path === '/' || (path.startsWith('/') && path.slice(1).split('/').every(validName))
const credentials = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  scope: z.string(),
  authorized_paths: z.array(z.string().refine(absolute)).min(1),
})
const saved = credentials.extend({
  client,
  id: z.uuid(),
  expiresAt: z.int().positive(),
  renewAt: z.int().positive(),
})
type Grant = z.infer<typeof saved>
type Client = z.infer<typeof client>
type Pending = { id: string; state: string; client: Client; deadline: number }
export type DirectoryOptions = { request?: typeof fetch; now?: () => number; client?: Client }
const expired = () => new Problem('目录授权已失效，请重新登录百度并选择目录。', 401)
const changed = () => new Problem('目录授权已更改，请刷新后重试。', 409)
const denied = () => new Problem('该目录未获授权，请在「目录授权」中重新选择范围。', 403)
const invalid = () => new Problem('百度未返回完整的目录授权，请核对应用权限后重新登录。', 502)

function authFailure(errno: unknown) {
  const code = typeof errno === 'number' ? String(errno) : errno
  switch (code) {
    case '20030':
      return new Problem(
        '百度提示回调地址不匹配（20030）。请核对应用安全设置中的完整地址，修改后可能需要一小时生效。',
      )
    case '20031':
      return new Problem('应用没有请求的网盘权限（20031）。请在百度网盘开放平台核对应用权限。')
    case '20038':
    case '20039':
      return new Problem(`百度应用校验失败（${code}），请核对 AppKey 和 SecretKey。`, 401)
    case '20034':
    case '20036':
      return new Problem(
        `百度授权码无效或已过期（${code}）。请关闭旧的百度页面，重新登录并选择目录。`,
        401,
      )
    case '20037':
    case '20040':
      return expired()
    case '20033':
      return new Problem('百度网盘授权服务繁忙（20033），请稍后重试。', 503)
    default:
      return undefined
  }
}

// The callback is opened in a different browser tab. Never echo callback parameters there.
function callbackError(message: string) {
  const safe = message.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  return `<!doctype html>
    <html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>百度网盘授权未完成 · Easy GEO</title><link rel="stylesheet" href="/app.css"></head>
    <body class="bd-return"><main class="ws"><h1>百度网盘授权未完成</h1><p>${safe}</p>
    <a href="/#accounts/baidu">返回网盘授权</a></main></body></html>`
}

export function inside(paths: string[], path: string) {
  return paths.some((root) => root === '/' || path === root || path.startsWith(root + '/'))
}

// Show only the ancestors of selected folders. Never list an ungranted parent at Baidu.
export function directoryView(paths: string[], path: string, page: number): Listing | undefined {
  if (!absolute(path || '/')) throw new Problem('网盘目录无效')
  if (inside(paths, path)) return
  const parent = path + '/'
  const names = [
    ...new Set(
      paths.filter((p) => p.startsWith(parent)).map((p) => p.slice(parent.length).split('/')[0]),
    ),
  ]
  if (!names.length) throw denied()
  const start = (page - 1) * pageSize
  return {
    virtual: true,
    items: names.slice(start, start + pageSize).map((name) => ({
      name,
      path: parent + name,
      dir: true,
      key: 'folder:' + parent + name,
      size: 0,
    })),
    more: names.length > start + pageSize,
  }
}

export function directoryAuth({ app, store }: Context, port: number, options: DirectoryOptions) {
  const now = options.now ?? Date.now
  const request = options.request ?? fetch
  const file = join(store.dir, 'baidu-directory.sealed')
  const redirect = 'http://127.0.0.1:' + port + callback
  const configured = client.safeParse(
    options.client ?? {
      appKey: process.env.EASY_GEO_BAIDU_APP_KEY,
      secretKey: process.env.EASY_GEO_BAIDU_SECRET_KEY,
    },
  ).data
  let grant: Grant | undefined
  // Keep a first-time setup in this server process across timed-out consent pages.
  // It is written to disk only as part of a successfully encrypted grant.
  let setup: Client | undefined
  let pending: Pending | undefined
  let exchanging: Pending | undefined
  let warning = ''
  let error = ''
  let revoked = false
  let closed = false
  let timer: NodeJS.Timeout | undefined
  let renewing: Promise<Grant> | undefined

  async function exchange(
    keys: Client,
    params: { refresh_token: string } | { code: string; state: string; redirect_uri: string },
    previous?: Grant,
  ): Promise<Grant> {
    const url = 'https://pan.baidu.com/xpan/oauth/' + (previous ? 'refreshtoken' : 'code2token')
    const result = await request(url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: keys.appKey, client_secret: keys.secretKey, ...params }),
    })
      .then(async (response) => ({ ok: response.ok, body: await response.json() }))
      .catch(() => {
        throw new Problem('暂时无法连接百度网盘授权服务，请稍后重试。', 502)
      })
    const errno = result.body?.errno
    const failure = authFailure(errno)
    if (failure) throw failure
    if (!result.ok || errno !== 0) throw invalid()
    const data = result.body.data ?? result.body
    const parsed = credentials.extend({ expires_in: z.int().positive().max(315360000) }).safeParse({
      ...data,
      scope: data.scope ?? previous?.scope,
      authorized_paths: data.authorized_paths ?? previous?.authorized_paths,
    })
    if (!parsed.success) throw invalid()
    const { expires_in, ...tokens } = parsed.data
    const expiresAt = now() + expires_in * 1000
    return {
      ...tokens,
      client: keys,
      id: previous?.id ?? randomUUID(),
      expiresAt,
      renewAt: expiresAt - Math.min(24 * 3600000, expires_in * 200),
    }
  }

  async function save(next: Grant, current: () => boolean) {
    const temp = file + '.' + randomUUID() + '.tmp'
    try {
      const encrypted = await seal(prefix + JSON.stringify(next))
      if (closed || !current()) throw changed()
      writeFileSync(temp, encrypted, { flag: 'wx', mode: 0o600, flush: true })
      renameSync(temp, file)
    } catch (e) {
      if (e instanceof Problem) throw e
      if (existsSync(temp)) rmSync(temp, { force: true })
      throw new Problem('本机无法加密保存目录授权，请检查数据目录后重新授权。', 500)
    }
    grant = next
    setup = undefined
    revoked = false
    warning = ''
    schedule()
  }

  function schedule(retry = false) {
    clearTimeout(timer)
    if (closed || !grant || revoked) return
    const wait = retry ? 5 * 60000 : Math.max(0, grant.renewAt - now())
    timer = setTimeout(
      () => {
        if (grant && now() < grant.renewAt) schedule()
        else void access().catch(() => {})
      },
      Math.min(wait, 2147483647),
    )
    timer.unref()
  }

  async function renew(old: Grant) {
    let next: Grant | undefined
    try {
      next = await exchange(old.client, { refresh_token: old.refresh_token }, old)
      await save(next, () => grant === old)
      return next
    } catch (e) {
      if (grant !== old || closed) throw changed()
      // A successful exchange consumes the old refresh token, even if the disk write fails.
      if (next || (e instanceof Problem && e.statusCode === 401)) revoked = true
      warning = revoked ? expired().message : '百度网盘暂时无法自动续期，稍后会重试。'
      schedule(true)
      if (revoked || now() >= old.expiresAt) throw new Problem(warning, revoked ? 401 : 502)
      return old
    }
  }

  async function access(stale?: string) {
    if (revoked) throw expired()
    if (!grant) throw new Problem('请先在「目录授权」登录百度网盘。', 409)
    if (now() < grant.renewAt && grant.access_token !== stale) return grant
    if (!renewing)
      renewing = renew(grant).finally(() => {
        renewing = undefined
      })
    return renewing
  }
  app.addHook('onReady', async () => {
    if (!existsSync(file)) return
    try {
      const raw = await seal(readFileSync(file, 'utf8'), true)
      if (!raw.startsWith(prefix)) throw invalid()
      grant = saved.parse(JSON.parse(raw.slice(prefix.length)))
      schedule()
    } catch {
      warning = '本机无法解密已保存的目录授权，请重新连接。'
    }
  })
  app.addHook('onClose', async () => {
    closed = true
    setup = undefined
    clearTimeout(timer)
    pending = exchanging = undefined
  })
  app.get('/api/baidu/oauth', async () => {
    if (pending && now() >= pending.deadline) {
      pending = undefined
      error = '本次登录已超时，请重新发起授权。'
    }
    return {
      configured: !!(configured || grant || setup),
      temporaryClient: !!setup,
      exchanging: !!exchanging,
      redirect,
      connected: !!grant && !revoked,
      pending: !!(pending || exchanging),
      ...(pending && { attemptId: pending.id, pendingUntil: pending.deadline }),
      saved: !!grant || existsSync(file),
      ...(grant &&
        !revoked && {
          id: grant.id,
          paths: grant.authorized_paths,
          scope: grant.scope,
          expiresAt: grant.expiresAt,
        }),
      ...(error || warning ? { error: error || warning } : {}),
    }
  })
  app.post('/api/baidu/oauth', async (req) => {
    const input = z
      .strictObject({
        confirm: z.literal(true),
        client: client.optional(),
        resume: z.boolean().optional(),
      })
      .parse(req.body)
    if (exchanging) throw new Problem('正在完成授权，请稍候。', 409)
    const resume = !input.client && pending && pending.deadline > now() ? pending : undefined
    const keys = resume?.client ?? input.client ?? setup ?? configured ?? grant?.client
    if (!keys) throw new Problem('请先配置百度网盘应用的 AppKey 和 SecretKey。')
    if (input.client && !grant && !configured) setup = input.client
    const state = resume?.state ?? randomBytes(32).toString('hex')
    pending = resume ?? { id: randomUUID(), state, client: keys, deadline: now() + 10 * 60000 }
    error = ''
    const url = new URL('https://pan.baidu.com/union/oauth/authorize')
    url.search = new URLSearchParams({
      client_id: keys.appKey,
      redirect_uri: redirect,
      state,
      show_dir: '1',
    }).toString()
    return { url: url.href, attemptId: pending.id }
  })
  app.post('/api/baidu/oauth/cancel', async (req) => {
    z.strictObject({ confirm: z.literal(true) }).parse(req.body)
    pending = exchanging = undefined
    error = ''
    return { pending: false }
  })
  app.get(callback, async (req, rep) => {
    rep.header('Referrer-Policy', 'no-referrer')
    const { state, code, errno } = req.query as Record<string, unknown>
    // The redirect URI can already carry state when the consent page appends it again.
    // Accept only the exact expected value in both positions. Never accept mixed states.
    const states = Array.isArray(state) ? state : [state]
    if (
      !pending ||
      !states.length ||
      states.length > 2 ||
      states.some((value) => value !== pending?.state) ||
      now() >= pending.deadline
    ) {
      const message =
        pending && now() < pending.deadline
          ? '此页面来自另一次登录。请使用 Easy GEO 中的「继续百度授权」，当前请求仍然有效。'
          : '此登录已过期或已结束。请返回 Easy GEO 检查连接，未连接时请重新登录。'
      return rep.code(403).type('text/html; charset=utf-8').send(callbackError(message))
    }
    const attempt = pending
    pending = undefined
    exchanging = attempt
    try {
      if (errno !== undefined && errno !== '0') {
        const number = typeof errno === 'string' && /^-?\d{1,8}$/.test(errno) ? Number(errno) : undefined
        throw authFailure(errno) ?? new Problem(baiduConsentMessage(number === 0 ? undefined : number))
      }
      if (typeof code !== 'string' || !code || code.length > 8192)
        throw new Problem('未收到有效的百度授权码。请重新登录并确认授权。')
      const next = await exchange(attempt.client, { code, state: attempt.state, redirect_uri: redirect })
      await save(next, () => exchanging === attempt)
      error = ''
      return rep.redirect('/baidu/oauth/complete')
    } catch (e) {
      const problem = e instanceof Problem ? e : invalid()
      if (exchanging === attempt) error = problem.message
      return rep
        .code(problem.statusCode)
        .type('text/html; charset=utf-8')
        .send(callbackError(problem.message))
    } finally {
      if (exchanging === attempt) exchanging = undefined
    }
  })
  app.get('/baidu/oauth/complete', async (_, rep) => {
    if (!grant || revoked) return rep.redirect('/#accounts')
    return rep.type('text/html; charset=utf-8').send(`<!doctype html>
      <html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>百度网盘已连接 · Easy GEO</title><link rel="stylesheet" href="/app.css"></head>
      <body class="bd-return"><main class="ws"><div class="bd-tick" aria-hidden="true">✓</div>
      <h1>百度网盘已连接</h1><p>原页面会自动更新。你可以关闭此页，或返回 Easy GEO 选择素材。</p>
      <a href="/#accounts">返回平台账号</a></main></body></html>`)
  })
  app.delete('/api/baidu/oauth', async () => {
    rmSync(file, { force: true })
    clearTimeout(timer)
    setup = grant = pending = exchanging = undefined
    warning = error = ''
    revoked = false
    return { connected: false }
  })
  return {
    access,
    async writable(folder: string, grantId?: string) {
      const auth = await access()
      if (grantId && grantId !== auth.id) throw changed()
      if (!inside(auth.authorized_paths, '/' + folder)) throw denied()
      return auth.access_token
    },
  }
}
