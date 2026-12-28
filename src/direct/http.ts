import { Problem } from '../workspace/errors.ts'
import type { Page } from 'playwright-core'
import type { DirectDraft, DirectState, Identity, Network } from './catalog.ts'
import { setTimeout as wait } from 'node:timers/promises'
export type Auth = {
  token: string
  app?: { id: string; secret: string }
  refresh?: string
  expires?: number
  target?: string
  pds?: string
  origin?: string
}
export type FilePart = { file: Blob; path: string; name: string }
export type Context = {
  net: Http
  account: Identity
  auth: Auth
  d: DirectDraft
  files: FilePart[]
  key: string
  confirmXWebPost?: boolean
  present?: (page: Page, clicked?: (done?: boolean) => void) => void
  begin: () => void
  record: (id: string, url?: string) => void
}
export type Outcome = { state: DirectState; message: string }
export const accepted: Outcome = { state: 'accepted', message: '已取得平台回执，公开状态以平台审核为准' }
export const pending: Outcome = { state: 'pending', message: '平台正在处理，请查询原记录，不要重复提交' }
export const form = (data: Record<string, string | Blob>) => {
  const f = new FormData()
  for (const [k, v] of Object.entries(data)) f.set(k, v)
  return f
}
export const json = (data: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(data),
})
export const required = (v: unknown, what = '作品编号') => {
  if (typeof v !== 'string' || !v.trim() || v.length > 1024)
    throw new Problem('未收到有效的' + what + '，请核实授权或平台记录', 422)
  return v
}
export const enc = encodeURIComponent
export const graphVersion = process.env.EASY_GEO_GRAPH_VERSION || 'v25.0'
export const graph = 'https://graph.facebook.com/' + graphVersion
export const insta = 'https://graph.instagram.com/' + graphVersion
export const threads = 'https://graph.threads.com/v1.0'
export const li = 'https://api.linkedin.com/rest/'
export const pin = 'https://api.pinterest.com/v5/'
export const tik = 'https://open.tiktokapis.com/v2/'
export const bsky = 'https://bsky.social/xrpc/'
export const liHeaders = {
  'LinkedIn-Version': process.env.EASY_GEO_LINKEDIN_VERSION || '202609',
  'X-Restli-Protocol-Version': '2.0.0',
}
export function instance() {
  const u = new URL(process.env.EASY_GEO_MASTODON_ORIGIN || 'https://mastodon.social')
  if (u.protocol !== 'https:' || u.username || u.password) throw new Problem('Mastodon 实例配置无效')
  return u.origin
}
export class Rejected extends Problem {}
export class Http {
  constructor(
    public request: typeof fetch = fetch,
    public sleep: (ms: number) => Promise<void> = (ms) => wait(ms),
  ) {}
  async raw(url: string, init: RequestInit = {}, token?: string) {
    const dest = new URL(url)
    if (dest.protocol !== 'https:' || dest.username || dest.password) throw new Problem('远端地址不安全')
    const headers = new Headers(init.headers)
    if (token) headers.set('Authorization', 'Bearer ' + token)
    let r: Response
    try {
      r = await this.request(url, {
        ...init,
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(init.body ? 300000 : 45000),
      })
    } catch {
      throw new Problem('无法连接 ' + dest.hostname + '，请检查网络或超时状态', 502)
    }
    if (!r.ok) {
      const reason =
        r.status === 401
          ? '授权过期，请重新连接'
          : r.status === 403
            ? '缺少账号或应用权限'
            : r.status === 429
              ? '请求超限，请稍后核实'
              : r.status === 400
                ? '请求被拒绝，请检查参数、素材和账号权限'
                : '平台请求失败'
      const E = r.status >= 400 && r.status < 500 && r.status !== 408 ? Rejected : Problem
      throw new E(dest.hostname + ' · ' + reason + ' (HTTP ' + r.status + ')', 422)
    }
    return r
  }
  async data(url: string, token?: string, init: RequestInit = {}) {
    const r = await this.raw(url, init, token)
    const v: Record<string, any> | null = await r.json().catch(() => null)
    if (!v || typeof v !== 'object') throw new Problem('平台没有返回可识别的数据', 422)
    if (v.error && v.error.code !== 'ok') throw new Rejected('平台拒绝请求，请核实授权与投稿参数', 422)
    return v
  }
  async poll<T>(check: () => Promise<T | undefined>, tries = 40) {
    for (let i = 0; i < tries; i++) {
      if (i) await this.sleep(2000)
      const value = await check()
      if (value !== undefined) return value
    }
    throw new Problem('平台尚未处理完成，请稍后核实', 422)
  }
}
export function userTarget(p: Network, target?: string) {
  if (p === 'googlebusiness' && !/^accounts\/\d+\/locations\/\d+$/.test(target || ''))
    throw new Problem('请填写 accounts/账号ID/locations/门店ID')
  if ((p === 'linkedin' || p === 'facebook') && target && !/^\d+$/.test(target))
    throw new Problem('请输入数字主页 ID')
}
