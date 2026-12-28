import { randomBytes, createHash } from 'node:crypto'
import { Problem } from '../workspace/errors.ts'
import {
  graph,
  graphVersion,
  insta,
  threads,
  liHeaders,
  tik,
  bsky,
  pin,
  required,
  userTarget,
  instance,
  form,
  json,
  Http,
  type Auth,
} from './http.ts'
import type { Network, Identity } from './catalog.ts'

const google = ['https://accounts.google.com/o/oauth2/v2/auth', 'https://oauth2.googleapis.com/token']
const configs: Partial<Record<Network, string[]>> = {
  youtube: [
    ...google,
    'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly',
  ],
  googlebusiness: [...google, 'https://www.googleapis.com/auth/business.manage'],
  facebook: [
    'https://www.facebook.com/' + graphVersion + '/dialog/oauth',
    graph + '/oauth/access_token',
    'pages_show_list,pages_read_engagement,pages_manage_posts',
  ],
  instagram: [
    'https://www.instagram.com/oauth/authorize',
    'https://api.instagram.com/oauth/access_token',
    'instagram_business_basic,instagram_business_content_publish',
  ],
  threads: [
    'https://threads.com/oauth/authorize',
    'https://graph.threads.com/oauth/access_token',
    'threads_basic,threads_content_publish',
  ],
  linkedin: [
    'https://www.linkedin.com/oauth/v2/authorization',
    'https://www.linkedin.com/oauth/v2/accessToken',
    'openid profile w_member_social',
  ],
  x: [
    'https://x.com/i/oauth2/authorize',
    'https://api.x.com/2/oauth2/token',
    'tweet.read tweet.write users.read media.write offline.access',
  ],
  pinterest: [
    'https://www.pinterest.com/oauth/',
    'https://api.pinterest.com/v5/oauth/token',
    'user_accounts:read,boards:read,pins:write',
  ],
  tiktok: [
    'https://www.tiktok.com/v2/auth/authorize/',
    'https://open.tiktokapis.com/v2/oauth/token/',
    'user.info.basic,video.upload,video.publish',
  ],
  mastodon: [
    instance() + '/oauth/authorize',
    instance() + '/oauth/token',
    'read:accounts write:statuses write:media',
  ],
}
const secret = () => randomBytes(36).toString('base64url')
const env = (p: Network, key: string) => process.env['EASY_GEO_' + p.toUpperCase() + '_' + key]?.trim()
const client = (p: Network) => ({ id: env(p, 'CLIENT_ID') || '', secret: env(p, 'CLIENT_SECRET') || '' })
type Flow = {
  p: Network
  state: string
  verifier: string
  redirect: string
  target?: string
  until: number
  id: string
  secret: string
}
export class OAuth {
  private flows = new Map<string, Flow>()
  constructor(
    private net: Http,
    private port: number,
  ) {}
  redirect(p: Network) {
    return env(p, 'REDIRECT_URI') || 'http://127.0.0.1:' + this.port + '/direct/callback/' + p
  }
  available() {
    return Object.fromEntries(
      (Object.keys(configs) as Network[])
        .filter((p) => client(p).id || p === 'mastodon')
        .map((p) => [p, this.redirect(p)]),
    )
  }
  cancel(p: Network) {
    for (const [k, v] of this.flows) if (v.p === p || v.until < Date.now()) this.flows.delete(k)
  }
  async start(p: Network, target?: string, custom?: { id: string; secret: string; redirect?: string }) {
    if (target) userTarget(p, target)
    const cfg = configs[p]
    if (!cfg) throw new Problem('该平台不使用 OAuth 授权')
    this.cancel(p)
    const flow: Flow = {
      p,
      ...(custom ?? client(p)),
      state: secret(),
      verifier: secret(),
      target,
      redirect: custom?.redirect || this.redirect(p),
      until: Date.now() + 600000,
    }
    let scope = env(p, 'SCOPES') || cfg[2]
    if (p === 'linkedin' && target && !env(p, 'SCOPES'))
      scope += ' w_organization_social rw_organization_admin'
    if (p === 'mastodon' && !flow.id) {
      const app = await this.net.data(
        instance() + '/api/v1/apps',
        undefined,
        json({ client_name: 'Easy GEO', redirect_uris: flow.redirect, scopes: scope }),
      )
      flow.id = required(app.client_id, '应用编号')
      flow.secret = required(app.client_secret, '应用凭证')
    }
    if (!flow.id) throw new Problem('请先配置该平台的开发者应用，或使用已授权令牌')
    const back = new URL(flow.redirect)
    if (
      flow.redirect !== 'http://127.0.0.1:' + this.port + '/direct/callback/' + p &&
      (back.protocol !== 'https:' || back.username || back.password || back.hash || back.search)
    )
      throw new Problem('服务端的授权返回地址配置无效')
    const u = new URL(cfg[0]),
      q = u.searchParams
    q.set(p === 'tiktok' ? 'client_key' : 'client_id', flow.id)
    q.set('response_type', 'code')
    q.set('scope', scope)
    q.set('redirect_uri', flow.redirect)
    q.set('state', flow.state)
    if (['x', 'youtube', 'googlebusiness', 'tiktok', 'mastodon'].includes(p)) {
      q.set(
        'code_challenge',
        createHash('sha256')
          .update(flow.verifier)
          .digest(p === 'tiktok' ? 'hex' : 'base64url'),
      )
      q.set('code_challenge_method', 'S256')
    }
    if (cfg[1] === google[1]) {
      q.set('access_type', 'offline')
      q.set('prompt', 'consent')
    }
    this.flows.set(flow.state, flow)
    const state = flow.state
    setTimeout(() => this.flows.delete(state), 600000).unref()
    return {
      url: u.href,
      manual: flow.redirect !== 'http://127.0.0.1:' + this.port + '/direct/callback/' + p,
    }
  }
  decline(p: Network, state: string) {
    if (this.flows.get(state)?.p === p) this.flows.delete(state)
  }
  async finish(p: Network, code: string, state: string, redirect?: URL) {
    const f = this.flows.get(state)
    if (!f || f.p !== p || f.until < Date.now()) throw new Problem('授权请求已过期或不匹配')
    const received = redirect ?? new URL('http://127.0.0.1:' + this.port + '/direct/callback/' + p)
    if (
      received.origin + received.pathname !==
      new URL(f.redirect).origin + new URL(f.redirect).pathname
    )
      throw new Problem('授权回调地址不匹配')
    this.flows.delete(state)
    return this.exchange(
      p,
      f,
      {
        grant_type: 'authorization_code',
        code,
        redirect_uri: f.redirect,
        ...(['x', 'youtube', 'googlebusiness', 'tiktok', 'mastodon'].includes(p)
          ? { code_verifier: f.verifier }
          : {}),
      },
      f.target,
    )
  }
  private async exchange(
    p: Network,
    app: { id: string; secret: string },
    data: Record<string, string>,
    target?: string,
  ): Promise<Auth> {
    const headers: Record<string, string> = {}
    if (p === 'pinterest' || (p === 'x' && app.secret))
      headers.Authorization = 'Basic ' + Buffer.from(app.id + ':' + app.secret).toString('base64')
    else {
      data[p === 'tiktok' ? 'client_key' : 'client_id'] = app.id
      if (app.secret) data.client_secret = app.secret
    }
    const v = await this.net.data(configs[p]![1], undefined, {
      method: 'POST',
      headers,
      body: p === 'instagram' || p === 'threads' ? form(data) : new URLSearchParams(data),
    })
    let resp = v.data?.[0] ?? v
    if (app.secret && (p === 'instagram' || p === 'threads' || p === 'facebook')) {
      const short = requiredToken(resp.access_token)
      if (p === 'facebook') {
        const q = new URLSearchParams({
          grant_type: 'fb_exchange_token',
          client_id: app.id,
          client_secret: app.secret,
          fb_exchange_token: short,
        })
        resp = await this.net.data(graph + '/oauth/access_token?' + q)
      } else {
        const q = new URLSearchParams({
          grant_type: p === 'threads' ? 'th_exchange_token' : 'ig_exchange_token',
          client_secret: app.secret,
          access_token: short,
        })
        resp = await this.net.data('https://graph.' + p + '.com/access_token?' + q)
      }
    }
    return {
      token: requiredToken(resp.access_token),
      app: resp.refresh_token || data.refresh_token ? { id: app.id, secret: app.secret } : undefined,
      refresh: resp.refresh_token || data.refresh_token,
      expires: resp.expires_in ? Date.now() + Number(resp.expires_in) * 1000 : undefined,
      target,
    }
  }
  async refresh(p: Network, auth: Auth) {
    if (
      (p === 'instagram' || p === 'threads') &&
      auth.expires &&
      auth.expires < Date.now() + 7 * 86400000 &&
      auth.expires > Date.now()
    ) {
      const q = new URLSearchParams({
        grant_type: p === 'threads' ? 'th_refresh_token' : 'ig_refresh_token',
        access_token: auth.token,
      })
      const renewed = await this.net.data('https://graph.' + p + '.com/refresh_access_token?' + q)
      return {
        ...auth,
        token: requiredToken(renewed.access_token),
        expires: Date.now() + Number(renewed.expires_in) * 1000,
      }
    }
    if (p === 'bluesky' && auth.refresh) {
      if (auth.expires && auth.expires > Date.now() + 60000) return auth
      const v = await this.net.data(bsky + 'com.atproto.server.refreshSession', auth.refresh, {
        method: 'POST',
      })
      return { ...auth, ...blueSession(v.accessJwt, v.refreshJwt) }
    }
    if (auth.expires && auth.expires < Date.now() + 60000 && auth.refresh && (auth.app || client(p).id))
      return this.exchange(
        p,
        auth.app ?? client(p),
        { grant_type: 'refresh_token', refresh_token: auth.refresh },
        auth.target,
      )
    return auth
  }
}
function requiredToken(t: unknown) {
  if (typeof t !== 'string' || !t || t.length > 16384 || /\s/.test(t))
    throw new Problem('未取得有效的授权令牌')
  return t
}
function blueSession(access: unknown, refresh: unknown): Auth {
  const token = requiredToken(access)
  // Only a refresh scheduling hint. The identity always comes from getSession.
  let expires = Date.now() + 120000
  try {
    const { exp } = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'))
    if (Number.isSafeInteger(exp)) expires = exp * 1000
  } catch {
    // Opaque access tokens use the short fallback interval.
  }
  return { token, refresh: requiredToken(refresh), expires }
}
export async function blueskyLogin(net: Http, identifier: string, password: string): Promise<Auth> {
  const v = await net.data(
    bsky + 'com.atproto.server.createSession',
    undefined,
    json({ identifier, password }),
  )
  return {
    ...blueSession(v.accessJwt, v.refreshJwt),
    pds: v.didDoc?.service?.find((s: { id: string }) => s.id.endsWith('#atproto_pds'))?.serviceEndpoint,
  }
}
export async function pageToken(net: Http, auth: Auth) {
  if (!auth.target) throw new Problem('通过 Facebook OAuth 连接时需要选择公共主页 ID')
  const page = await net.data(graph + '/' + auth.target + '?fields=id,access_token', auth.token)
  if (page.id !== auth.target) throw new Problem('无法确认所选主页')
  return { target: auth.target, token: requiredToken(page.access_token) }
}
export async function identity(net: Http, p: Network, a: Auth): Promise<Identity> {
  userTarget(p, a.target)
  const get = (u: string) => net.data(u, a.token)
  const profile = (id: unknown, name: unknown): Identity => ({
    id: required(id, '账号编号'),
    label: required(name, '账号名称'),
  })
  switch (p) {
    case 'youtube': {
      const v = await get('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true')
      const item = a.target
        ? v.items?.find((x: { id: string }) => x.id === a.target)
        : v.items?.length === 1
          ? v.items[0]
          : null
      return profile(item?.id, item?.snippet?.title)
    }
    case 'googlebusiness': {
      const loc = a.target!.split('/').slice(2).join('/')
      const v = await get(
        'https://mybusinessbusinessinformation.googleapis.com/v1/' + loc + '?readMask=name,title',
      )
      if (v.name !== loc) throw new Problem('未核实原门店')
      return profile(a.target, v.title)
    }
    case 'linkedin': {
      if (a.target) {
        const o = await net.data('https://api.linkedin.com/rest/organizations/' + a.target, a.token, {
          headers: liHeaders,
        })
        if (String(o.id) !== a.target) throw new Problem('组织编号不匹配')
        return profile('urn:li:organization:' + a.target, o.localizedName)
      }
      const v = await get('https://api.linkedin.com/v2/userinfo')
      return profile(v.sub ? 'urn:li:person:' + v.sub : null, v.name)
    }
    case 'pinterest': {
      const v = await get(pin + 'user_account')
      return profile(v.id, v.username)
    }
    case 'facebook': {
      const v = await get(graph + '/me?fields=id,name,category')
      if (!v.category || (a.target && a.target !== v.id))
        throw new Problem('请使用目标公共主页的 Page Access Token')
      return profile(v.id, v.name)
    }
    case 'instagram': {
      const v = await get(insta + '/me?fields=user_id,username,account_type')
      return profile(v.user_id || v.id, v.username)
    }
    case 'threads': {
      const v = await get(threads + '/me?fields=id,username')
      return profile(v.id, v.username)
    }
    case 'x': {
      const v = await get('https://api.x.com/2/users/me')
      return profile(v.data?.id, v.data?.username)
    }
    case 'mastodon': {
      if (a.origin && a.origin !== instance()) throw new Problem('实例地址已改变，请重新授权')
      const v = await get(instance() + '/api/v1/accounts/verify_credentials')
      const info = await get(instance() + '/api/v2/instance')
      return {
        ...profile(v.id, v.username + '@' + new URL(instance()).host),
        max: info.configuration?.statuses?.max_characters ?? 500,
      }
    }
    case 'bluesky': {
      const v = await get(bsky + 'com.atproto.server.getSession')
      a.pds =
        v.didDoc?.service?.find((s: { id: string }) => s.id.endsWith('#atproto_pds'))?.serviceEndpoint ||
        a.pds
      return profile(v.did, v.handle)
    }
    case 'tiktok': {
      const u = (await get(tik + 'user/info/?fields=open_id,display_name')).data?.user
      const result = profile(u?.open_id, u?.display_name)
      const v = await net
        .data(tik + 'post/publish/creator_info/query/', a.token, json({}))
        .catch(() => undefined)
      const c = v?.data
      if (Array.isArray(c?.privacy_level_options))
        result.creator = {
          privacy_level_options: c.privacy_level_options,
          comment_disabled: c.comment_disabled,
          duet_disabled: c.duet_disabled,
          stitch_disabled: c.stitch_disabled,
          max_video_post_duration_sec: c.max_video_post_duration_sec,
        }
      return result
    }
    default:
      throw new Problem('请在官方页面完成登录')
  }
}
