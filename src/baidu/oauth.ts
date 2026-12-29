import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { seal } from '../session.ts'
import type { Context } from '../workspace/context.ts'
import { Problem } from '../workspace/errors.ts'
import { pageSize, validName, type Listing } from './files.ts'
import { baiduReturn } from './consent.ts'
import { directoryWindow } from './login-window.ts'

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
type Pending = { id: string; state: string; client: Client; deadline: number; window?: AbortController }
export type DirectoryOptions = {
  request?: typeof fetch
  now?: () => number
  client?: Client
  openConsent?: typeof directoryWindow
}
const expired = () => new Problem('目录授权已失效，请重新登录百度并选择目录。', 401)
const changed = () => new Problem('目录授权已更改，请刷新后重试。', 409)
const denied = () => new Problem('该目录未获授权，请在「目录授权」中重新选择范围。', 403)
const invalid = () => new Problem('百度未返回完整的目录授权，请核对应用权限后重新登录。', 502)

function authFailure(errno: unknown) {
  const code = typeof errno === 'number' ? String(errno) : errno
  switch (code) {
    case '20030':
      return new Problem('百度提示回调地址不匹配（20030）。请确认这款应用未配置自定义回调地址。')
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

export function directoryAuth({ app, store }: Context, _port: number, options: DirectoryOptions) {
  const now = options.now ?? Date.now
  const request = options.request ?? fetch
  const file = join(store.dir, 'baidu-directory.sealed')
  let loginTimeout: NodeJS.Timeout | undefined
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
  function clearPending() {
    const last = pending
    pending = undefined
    last?.window?.abort()
    clearTimeout(loginTimeout)
  }

  function checkExpiry() {
    if (pending && now() >= pending.deadline) {
      clearPending()
      error = '本次登录已超时，请重新发起授权。'
    }
  }

  async function complete(address: string) {
    checkExpiry()
    const result = baiduReturn(address)
    if (!pending || !result || pending.state !== result.state)
      throw new Problem('百度返回地址无效，或与当前登录不匹配。请使用最新的授权窗口。', 403)
    const attempt = pending
    clearPending()
    exchanging = attempt
    try {
      const next = await exchange(attempt.client, result)
      await save(next, () => exchanging === attempt)
      error = ''
      return { connected: true }
    } catch (e) {
      const problem = e instanceof Problem ? e : invalid()
      if (exchanging === attempt) error = problem.message
      throw problem
    } finally {
      if (exchanging === attempt) exchanging = undefined
    }
  }

  function openWindow(attempt: Pending, url: string) {
    if (attempt.window) return
    const controller = new AbortController()
    attempt.window = controller
    const active = () => pending === attempt && attempt.window === controller
    const notice = (message: string) => {
      if (active()) error = message
    }
    void (options.openConsent ?? directoryWindow)(url, controller.signal, notice)
      .then(async (address) => {
        if (active()) await complete(address)
      })
      .catch((e) =>
        notice(e instanceof Problem ? e.message : '无法打开独立授权窗口，请检查 Chrome 或 Edge。'),
      )
      .finally(() => {
        if (active()) attempt.window = undefined
      })
  }

  app.addHook('onClose', async () => {
    closed = true
    setup = undefined
    clearTimeout(timer)
    clearPending()
    exchanging = undefined
  })
  app.get('/api/baidu/oauth', async () => {
    checkExpiry()
    return {
      configured: !!(configured || grant || setup),
      temporaryClient: !!setup,
      exchanging: !!exchanging,
      callbackMode: 'baidu-default',
      windowOpen: !!pending?.window,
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
        desktop: z.boolean().optional(),
      })
      .parse(req.body)
    if (exchanging) throw new Problem('正在完成授权，请稍候。', 409)
    checkExpiry()
    const resume = !input.client ? pending : undefined
    const keys = resume?.client ?? input.client ?? setup ?? configured ?? grant?.client
    if (!keys) throw new Problem('请先配置百度网盘应用的 AppKey 和 SecretKey。')
    if (input.client && !grant && !configured) setup = input.client
    if (!resume) {
      clearPending()
      pending = {
        id: randomUUID(),
        state: randomBytes(32).toString('hex'),
        client: keys,
        deadline: now() + 600000,
      }
      loginTimeout = setTimeout(checkExpiry, 600000)
      loginTimeout.unref()
    }
    const attempt = pending!
    const url = new URL('https://pan.baidu.com/union/oauth/authorize')
    // No registered callback: Baidu chooses the HTTPS return address. The same
    // address, learned from the completed navigation, is used in code2token.
    url.search = new URLSearchParams({
      client_id: keys.appKey,
      state: attempt.state,
      show_dir: '1',
    }).toString()
    if (!attempt.window) error = ''
    if (input.desktop) {
      openWindow(attempt, url.href)
      return { attemptId: attempt.id }
    }
    return { url: url.href, attemptId: attempt.id }
  })
  app.post('/api/baidu/oauth/finish', async (req) => {
    const { address } = z
      .strictObject({ confirm: z.literal(true), address: z.string().max(16384) })
      .parse(req.body)
    return complete(address)
  })
  app.post('/api/baidu/oauth/cancel', async (req) => {
    z.strictObject({ confirm: z.literal(true) }).parse(req.body)
    clearPending()
    exchanging = undefined
    error = ''
    return { pending: false }
  })
  app.delete('/api/baidu/oauth', async () => {
    rmSync(file, { force: true })
    clearTimeout(timer)
    clearPending()
    setup = grant = exchanging = undefined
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
