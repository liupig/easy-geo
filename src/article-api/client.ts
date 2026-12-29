import { z } from 'zod'
import type { Platform, Draft } from '../catalog.ts'
import { seal } from '../session.ts'
import { richArticle } from '../workspace/format.ts'
import { Expired, StepError } from '../platforms/tools.ts'
import { Refused } from '../buffer.ts'
import { send, type Request } from './transport.ts'
import type { WorkLink } from '../workspace/contracts.ts'

export const articleConnection = z.strictObject({
  token: z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .regex(/^[ -~]+$/)
    .optional(),
  target: z.string().trim().min(1).max(255).optional(),
  user: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[^:\r\n]+$/)
    .optional(),
  branch: z.string().trim().min(1).max(120).optional(),
  cli: z.boolean().optional(),
})
type Config = z.infer<typeof articleConnection>
type Session = Config & { p: Platform; identity: string; label: string }
type Json = Record<string, unknown>
const bases: Partial<Record<Platform, string>> = {
  devto: 'https://dev.to/api',
  github: 'https://api.github.com',
  qiita: 'https://qiita.com/api/v2',
}
const str = (s: unknown) => (typeof s === 'string' ? s : '')
const obj = (x: unknown) => (x && typeof x === 'object' ? (x as Json) : {})
const integer = (v: unknown) =>
  typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? String(v) : ''
const noProof = () => new StepError('未收到与本篇匹配的发布回执，请先核对平台记录，避免重复发布')
const same = (a: string, b: string) =>
  a.replace(/\r\n/g, '\n').trim() === b.replace(/\r\n/g, '\n').trim()
const validBranch = (s: string) =>
  /^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(s) &&
  !s.includes('..') &&
  !s.includes('//') &&
  !s.endsWith('/') &&
  !s.endsWith('.') &&
  !s.endsWith('.lock')
const filePath = (d: Draft) => 'docs/articles/' + d.articleSlug + '.md'
export const docBody = (d: Draft) =>
  (d.body.trimStart().startsWith('# ' + d.title + '\n') ? '' : '# ' + d.title + '\n\n') +
  d.body.trimEnd() +
  '\n'
function target(p: Platform, input: unknown) {
  const c = articleConnection.parse(input)
  if (p === 'github') {
    if (
      !c.target ||
      !/^[a-zA-Z0-9][\w-]{0,38}\/[a-zA-Z0-9_-][\w.-]{0,99}$/.test(c.target) ||
      c.target.includes('..') ||
      (c.branch && !validBranch(c.branch))
    )
      throw new StepError('请提供正确的 owner/repo 和分支名')
    if (!!c.cli === !!c.token) throw new StepError('请仅选择 GitHub CLI 或受限令牌其中一种')
  } else {
    if (!c.token || c.cli) throw new StepError('缺少平台授权，请在账号页连接')
    if (p === 'wordpress') {
      let u: URL
      try {
        u = new URL(c.target || '')
      } catch {
        throw new StepError('请填写 WordPress 站点 HTTPS 地址')
      }
      if (
        !c.user ||
        u.protocol !== 'https:' ||
        u.username ||
        u.password ||
        u.port ||
        u.search ||
        u.hash ||
        !u.hostname.includes('.') ||
        /^[\d.]+$|\.(local|internal|localhost|home|lan)$/i.test(u.hostname)
      )
        throw new StepError('请提供公网 HTTPS 站点、用户名和应用程序密码')
      c.target = u.href.replace(/\/$/, '')
    } else if (p !== 'devto' && p !== 'qiita') throw new StepError('不支持的文章平台')
  }
  return c
}

export class ArticleClient {
  constructor(private transport: typeof send = send) {}
  private async call(p: Platform, c: Config, path: string, body?: Json, anonymous = false) {
    const headers: Record<string, string> = { 'User-Agent': 'Easy-GEO/1.0', Accept: 'application/json' }
    if (p === 'devto') headers.Accept = 'application/vnd.forem.api-v1+json'
    if (!anonymous && c.token) {
      if (p === 'devto') headers['api-key'] = c.token
      else if (p === 'wordpress')
        headers.Authorization = 'Basic ' + Buffer.from(c.user + ':' + c.token).toString('base64')
      else headers.Authorization = 'Bearer ' + c.token
    }
    const base = p === 'wordpress' ? c.target + '/wp-json/wp/v2' : bases[p]
    if (!base || !path.startsWith('/')) throw new StepError('文章路由不正确')
    if (body) headers['Content-Type'] = 'application/json'
    const request: Request = {
      url: base + path,
      method: body ? (p === 'github' ? 'PUT' : 'POST') : 'GET',
      headers,
      body: body ? JSON.stringify(body) : undefined,
      cli: !anonymous && p === 'github' && c.cli,
      wordpress: p === 'wordpress',
    }
    const { status, data } = await this.transport(request)
    if (status === 401 && !anonymous && !body) throw new Expired('账号授权失效，请重新连接')
    if (status >= 400 && status < 500 && ![408, 425, 429].includes(status)) {
      const reason =
        status === 403
          ? '无发布权限或请求受限'
          : status === 404
            ? '资源不存在或无权访问'
            : status === 409 || status === 422
              ? '内容校验失败或文件已存在'
              : '请核对授权和投稿参数'
      throw new Refused('文章 API 返回 ' + status + '，' + reason)
    }
    if (status !== (body ? 201 : 200))
      throw new StepError('文章 API 响应异常（' + status + '），请核实平台记录')
    return data
  }
  private async account(p: Platform, c: Config) {
    let label = '',
      identity = ''
    if (p === 'github') {
      const me = await this.call(p, c, '/user')
      const repo = await this.call(p, c, '/repos/' + c.target)
      if (
        !integer(me.id) ||
        !str(me.login) ||
        !integer(repo.id) ||
        str(repo.full_name).toLowerCase() !== c.target!.toLowerCase() ||
        repo.archived !== false ||
        obj(repo.permissions).push !== true
      )
        throw new StepError('无法确认 GitHub 仓库或写入权限')
      c.target = str(repo.full_name)
      c.branch ||= str(repo.default_branch)
      if (!validBranch(c.branch)) throw new StepError('无效的 GitHub 分支')
      const branch = await this.call(
        p,
        c,
        '/repos/' + c.target + '/branches/' + encodeURIComponent(c.branch),
      )
      if (branch.name !== c.branch) throw new StepError('分支核实失败')
      identity = [me.id, repo.id, c.branch].join(':')
      label = me.login + ' · ' + c.target + ' @ ' + c.branch
    } else if (p === 'wordpress') {
      const me = await this.call(p, c, '/users/me?context=edit')
      if (!integer(me.id) || obj(me.capabilities).publish_posts !== true)
        throw new StepError('WordPress 账号无发布文章权限')
      identity = c.target + ':' + me.id
      label = str(me.name) + ' · ' + c.target
    } else {
      const me = await this.call(p, c, p === 'devto' ? '/users/me' : '/authenticated_user')
      identity = p === 'devto' ? integer(me.id) : integer(me.permanent_id) || str(me.id)
      label = p === 'devto' ? str(me.username) : str(me.id)
    }
    if (!identity || !label) throw new StepError('无法核实文章发布身份')
    return { identity, label }
  }
  async connect(p: Platform, input: unknown) {
    const c = target(p, input)
    const who = await this.account(p, c)
    return { ...who, session: await seal(JSON.stringify({ ...c, p, ...who })) }
  }
  private async load(p: Platform, session: string) {
    try {
      const s = JSON.parse(await seal(session, true)) as Session
      if (s.p !== p || !s.identity) throw Error()
      return s
    } catch {
      throw new Expired('文章账号授权不可用，请重新连接')
    }
  }
  async verify(p: Platform, session: string) {
    const s = await this.load(p, session)
    const who = await this.account(p, s)
    if (who.identity !== s.identity || who.label !== s.label)
      throw new Expired('发布身份或目标已变化，请重新连接')
    return s
  }
  async publish(p: Platform, session: string, d: Draft, commit: () => void): Promise<WorkLink> {
    if (d.kind !== 'article' || d.platforms.length !== 1 || d.platforms[0] !== p)
      throw new StepError('文章发布目标不匹配')
    const s = await this.verify(p, session)
    let path: string, payload: Json
    if (p === 'github') {
      if (!d.articleSlug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(d.articleSlug))
        throw new StepError('文档文件名无效')
      path = '/repos/' + s.target + '/contents/' + filePath(d)
      payload = {
        message: 'docs: ' + d.title,
        content: Buffer.from(docBody(d)).toString('base64'),
        branch: s.branch,
      }
    } else if (p === 'devto') {
      path = '/articles'
      payload = {
        article: {
          title: d.title,
          body_markdown: d.body,
          published: true,
          tags: d.tags.join(','),
          canonical_url: d.canonicalUrl || undefined,
        },
      }
    } else if (p === 'qiita') {
      path = '/items'
      payload = {
        title: d.title,
        body: d.body,
        private: false,
        tags: d.tags.map((name) => ({ name, versions: [] })),
      }
    } else {
      path = '/posts'
      payload = {
        title: d.title,
        content: richArticle(d.body),
        excerpt: d.summary || undefined,
        status: 'publish',
      }
    }
    commit()
    const r = await this.call(p, s, path, payload)
    if (p === 'github') {
      const f = obj(r.content)
      if (f.path !== filePath(d) || !/^[a-f0-9]{40,64}$/.test(str(f.sha)) || !str(obj(r.commit).sha))
        throw noProof()
      const url = 'https://github.com/' + s.target + '/blob/' + s.branch + '/' + filePath(d)
      if (f.html_url !== url) throw noProof()
      return { workId: str(f.sha), url }
    }
    const workId = p === 'qiita' ? str(r.id) : integer(r.id)
    const url = str(p === 'wordpress' ? r.link : r.url)
    if (!workId || !this.matches(p, s, d, r, workId, url)) throw noProof()
    return { workId, url }
  }
  private matches(p: Platform, s: Session, d: Draft, r: Json, id: string, url: string) {
    let u: URL
    try {
      u = new URL(url)
    } catch {
      return false
    }
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash) return false
    if (p === 'wordpress') {
      const title = obj(r.title)
      return (
        u.origin === new URL(s.target!).origin &&
        integer(r.id) === id &&
        r.link === url &&
        r.status === 'publish' &&
        String(r.author) === s.identity.split(':').at(-1) &&
        (title.raw === d.title ||
          title.rendered === d.title ||
          title.rendered === d.title.replaceAll('&', '&amp;'))
      )
    }
    if (r.url !== url || r.title !== d.title) return false
    if (p === 'devto')
      return (
        integer(r.id) === id &&
        u.host === 'dev.to' &&
        u.pathname.startsWith('/' + s.label + '/') &&
        str(obj(r.user).username) === s.label &&
        r.published !== false &&
        !!r.published_at
      )
    return (
      /^[a-f0-9]{20}$/.test(id) &&
      r.id === id &&
      r.private === false &&
      obj(r.user).id === s.label &&
      u.host === 'qiita.com' &&
      u.pathname === '/' + s.label + '/items/' + id
    )
  }
  // A public receipt requires a second read without a key, cookies, or the GitHub CLI.
  async inspect(p: Platform, session: string, d: Draft, id: string, url: string) {
    const s = await this.load(p, session)
    if (p === 'github') {
      if (
        !/^[0-9a-f]{40,64}$/.test(id) ||
        url !== 'https://github.com/' + s.target + '/blob/' + s.branch + '/' + filePath(d)
      )
        return false
      const f = await this.call(
        p,
        s,
        '/repos/' + s.target + '/contents/' + filePath(d) + '?ref=' + encodeURIComponent(s.branch!),
        undefined,
        true,
      )
      return (
        f.sha === id &&
        f.path === filePath(d) &&
        f.html_url === url &&
        f.encoding === 'base64' &&
        Buffer.from(str(f.content), 'base64').toString() === docBody(d)
      )
    }
    if (!(p === 'qiita' ? /^[a-f0-9]{20}$/ : /^\d+$/).test(id)) return false
    const path = p === 'devto' ? '/articles/' : p === 'qiita' ? '/items/' : '/posts/'
    const r = await this.call(p, s, path + id, undefined, true)
    if (!this.matches(p, s, d, r, id, url)) return false
    if (p === 'wordpress') {
      const clean = (x: string) =>
        x
          .replace(/<[^>]*>/g, '')
          .replace(/\s+/g, '')
          .trim()
      const expected = clean(richArticle(d.body))
      return !!expected && clean(str(obj(r.content).rendered)) === expected
    }
    return same(str(p === 'devto' ? r.body_markdown : r.body), d.body)
  }
}
