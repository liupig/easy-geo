import { articleLink } from './work-link.ts'
import type { DatabaseSync } from 'node:sqlite'
import { modeFor, resolved, type Draft, type Platform } from '../shared.ts'
import { atomic, uid, row, rows, digest } from './db.ts'
import { Problem } from './errors.ts'
import type { Evidence, Profile, WorkLink } from './contracts.ts'

export type PrivateAccount = {
  session: string | null
  generation: string | null
  state: string
  updated: number
  label: string
  platform: Platform
}
export type Target = { profile?: string; revision?: string; scheduled?: number; label?: string }
const domains: Record<Platform, string> = {
  devto: 'dev.to',
  github: 'github.com',
  wordpress: 'wordpress.com',
  qiita: 'qiita.com',
  douyin: 'douyin.com',
  bilibili: 'bilibili.com',
  kuaishou: 'kuaishou.com',
  xiaohongshu: 'xiaohongshu.com',
  weibo: 'weibo.com',
  csdn: 'csdn.net',
  juejin: 'juejin.cn',
  zhihu: 'zhihu.com',
  toutiao: 'toutiao.com',
  cnblogs: 'cnblogs.com',
  channels: 'channels.weixin.qq.com',
  wechat: 'mp.weixin.qq.com',
  sohu: 'sohu.com',
  netease: '163.com',
  jianshu: 'jianshu.com',
  baijiahao: 'baidu.com',
  penguin: 'qq.com',
  youtube: 'youtube.com',
  tiktok: 'tiktok.com',
  instagram: 'instagram.com',
  facebook: 'facebook.com',
  linkedin: 'linkedin.com',
  pinterest: 'pinterest.com',
  x: 'x.com',
  threads: 'threads.com',
  mastodon: 'mastodon.social',
  bluesky: 'bsky.app',
  substack: 'substack.com',
  googlebusiness: 'google.com',
}
export function canonicalLink(input: string, p?: Platform) {
  let u: URL
  try {
    u = new URL(input)
  } catch {
    throw new Problem('无效的作品链接')
  }
  if (
    u.protocol !== 'https:' ||
    u.username ||
    u.password ||
    u.port ||
    u.hostname === 'localhost' ||
    !u.hostname.includes('.') ||
    /^[\d.]+$/.test(u.hostname)
  )
    throw new Problem('只接受公开的 HTTPS 作品链接')
  if (p) {
    const names = [
      domains[p],
      ...((
        {
          youtube: ['youtu.be'],
          x: ['twitter.com'],
          threads: ['threads.net'],
          weibo: ['weibo.cn'],
          googlebusiness: ['g.page'],
          kuaishou: ['gifshow.com'],
        } as Partial<Record<Platform, string[]>>
      )[p] ?? []),
    ]
    if (
      !names.some((n) => u.hostname === n || u.hostname.endsWith('.' + n)) &&
      !(p === 'mastodon' && /^\/@[^/]+\/\d+/.test(u.pathname))
    )
      throw new Problem('链接与目标平台不符')
    if (
      u.pathname === '/' ||
      /^\/(platform|creator|manage|cgi-bin|account|settings|login|editor|dashboard)(\/|$)/i.test(
        u.pathname,
      ) ||
      /^(creator|member|studio|passport)\./.test(u.hostname)
    )
      throw new Problem('请填写作品链接，不能填写管理页')
  }
  for (const k of [...u.searchParams.keys()]) {
    if (/token|session|password|signature|secret|cookie|auth|ticket|^key$/i.test(k))
      throw new Problem('链接含有敏感参数')
    if (/^(utm_|spm$|share_source$|fbclid$|gclid$|si$)/i.test(k)) u.searchParams.delete(k)
  }
  u.hash = ''
  u.searchParams.sort()
  return u.href
}
export { fromWork } from './work-link.ts'
export class Ledger {
  constructor(public db: DatabaseSync) {}
  youtubeSlot(generation: string) {
    return (
      row<{ slot: string }>(
        this.db,
        "SELECT slot FROM direct_connections WHERE generation=? AND (slot='youtube:browser' OR slot LIKE 'youtube:browser:%')",
        generation,
      )?.slot ?? 'youtube:browser'
    )
  }
  account(p: Platform, id: string = p): PrivateAccount {
    if (p === 'youtube' && (id === 'youtube:browser' || id.startsWith('youtube:browser:'))) {
      const browser = row<{ session: string; generation: string; info: string }>(
        this.db,
        'SELECT session,generation,info FROM direct_connections WHERE slot=?',
        id,
      )
      return {
        platform: p,
        state: browser ? (JSON.parse(browser.info).needsLogin ? 'expired' : 'connected') : 'offline',
        session: browser?.session ?? null,
        generation: browser?.generation ?? null,
        label: browser ? JSON.parse(browser.info).identity.label : 'YouTube 网页频道',
        updated: 0,
      }
    }
    const record =
      id === p
        ? row<PrivateAccount>(
            this.db,
            "SELECT state,session,generation,updated,id AS platform,CASE WHEN message='' THEN '默认账号' ELSE message END AS label FROM accounts WHERE id=?",
            p,
          )
        : row<PrivateAccount>(this.db, 'SELECT * FROM profiles WHERE id=? AND platform=?', id, p)
    if (!record) throw new Problem('账号不存在或与目标不符', 404)
    return record
  }
  profiles(): Profile[] {
    const defaults = rows<Profile>(
      this.db,
      "SELECT id,id AS platform,CASE WHEN message='' THEN '默认账号' ELSE message END AS label,state,updated FROM accounts WHERE state='connected'",
    ).map((x) => ({ ...x, primary: true }))
    return [
      ...defaults,
      ...rows<Profile>(
        this.db,
        "SELECT id,platform,label,state,updated FROM profiles WHERE state<>'offline' ORDER BY updated DESC",
      ).map((x) => ({ ...x, primary: false })),
    ]
  }
  detach(id: string) {
    this.db
      .prepare(
        "UPDATE schedules SET state='paused',version=version+1,message='账号已断开或更换，请重新核对' WHERE profile=? AND state='planned'",
      )
      .run(id)
    for (const group of rows<{ id: string; members: string }>(this.db, 'SELECT * FROM profile_groups')) {
      const members: string[] = JSON.parse(group.members)
      if (members.includes(id))
        this.db
          .prepare('UPDATE profile_groups SET members=? WHERE id=?')
          .run(JSON.stringify(members.filter((member) => member !== id)), group.id)
    }
  }
  updateAccount(p: Platform, id: string, session: string | null, expire = false) {
    const sql = id === p ? 'accounts' : 'profiles'
    if (expire) this.detach(id)
    if (expire)
      this.db
        .prepare(
          'UPDATE ' + sql + " SET state='expired',session=NULL,generation=NULL,updated=? WHERE id=?",
        )
        .run(Date.now(), id)
    else
      this.db
        .prepare('UPDATE ' + sql + " SET session=?,updated=? WHERE id=? AND state='connected'")
        .run(session, Date.now(), id)
  }
  signature(d: Draft, p: Platform) {
    const payload = resolved(d, p)
    const hash = (id: string) =>
      this.db.prepare('SELECT hash FROM media_digests WHERE id=?').get(id)?.hash ?? id
    return digest([
      p,
      d.kind,
      modeFor(p, d.kind),
      payload.title,
      payload.body.replace(/media:([a-f0-9-]{36})/gi, (_, id) => String(hash(id))),
      payload.tags,
      payload.media.map(hash),
      payload.cover ? hash(payload.cover) : null,
      ...(p === 'github' ? [payload.articleSlug] : []),
    ])
  }
  duplicate(d: Draft, p: Platform, profile: string) {
    const generation = this.account(p, profile).generation
    const result = row<{ id: string; state: string; job: string }>(
      this.db,
      `SELECT m.id,d.state,d.job FROM delivery_meta m JOIN deliveries d USING(job,platform)
      WHERE m.signature=? AND m.profile=? AND (d.state IN ('queued','preparing','verifying','submitting','unknown','forwarded')
      OR (d.state IN ('accepted','drafted') AND d.generation=? AND d.updated>?)) ORDER BY CASE WHEN d.state IN ('accepted','drafted') THEN 1 ELSE 0 END,d.updated DESC LIMIT 1`,
      this.signature(d, p),
      profile,
      generation,
      Date.now() - 86400000,
    )
    if (result && !['accepted', 'drafted'].includes(result.state)) return result
    const plan = row<{ id: string; state: string; job: string }>(
      this.db,
      "SELECT id,state,id AS job FROM schedules WHERE profile=? AND signature=? AND state IN ('planned','changing','uncertain') ORDER BY state='planned',due LIMIT 1",
      profile,
      this.signature(d, p),
    )
    return plan ?? result
  }
  attach(job: string, p: Platform, d: Draft, t: Target = {}) {
    const id = uid(),
      profile = t.profile ?? p
    const a = this.account(p, profile)
    this.db
      .prepare(
        'INSERT INTO delivery_meta(id,job,platform,profile,label,mode,payload,revision,scheduled,signature) VALUES(?,?,?,?,?,?,?,?,?,?)',
      )
      .run(
        id,
        job,
        p,
        profile,
        t.label || a.label,
        modeFor(p, d.kind),
        JSON.stringify(resolved(d, p)),
        t.revision ?? null,
        t.scheduled ?? null,
        this.signature(d, p),
      )
    this.event(id, 'queue', '已确认账号和定稿')
  }
  event(id: string, source: string, detail: string) {
    this.db
      .prepare(
        `INSERT INTO delivery_events(delivery,attempt,at,state,source,detail)
    SELECT m.id,m.attempt,?,d.state,?,? FROM delivery_meta m JOIN deliveries d USING(job,platform) WHERE m.id=?`,
      )
      .run(Date.now(), source, detail, id)
    this.db.prepare('UPDATE delivery_meta SET version=version+1 WHERE id=?').run(id)
  }
  get(id: string) {
    const r = row<Omit<Evidence, 'payload'> & { payload: string }>(
      this.db,
      'SELECT m.*,d.state FROM delivery_meta m JOIN deliveries d USING(job,platform) WHERE m.id=?',
      id,
    )
    if (!r) throw new Problem('未找到投递记录', 404)
    return { ...r, payload: JSON.parse(r.payload) as Draft }
  }
  forJob(job: string, p: Platform) {
    const id = this.db.prepare('SELECT id FROM delivery_meta WHERE job=? AND platform=?').get(job, p)?.id
    if (!id) throw new Problem('缺少投递快照', 409)
    return this.get(String(id))
  }
  proof(id: string, link: Partial<WorkLink>, source: string, published?: number) {
    const old = this.get(id)
    let url: string | undefined
    if (link.url)
      try {
        // The article client already checked the exact origin of the bound, self-hosted site.
        url = canonicalLink(
          link.url,
          old.platform === 'wordpress' && source === 'platform' ? undefined : old.platform,
        )
      } catch (e) {
        if (source === 'manual') throw e
      }
    if (old.workId && link.workId && old.workId !== link.workId)
      throw new Problem('作品编号冲突，请核对原始投稿', 409)
    const expected = old.workId || link.workId
    const article = articleLink(old.platform, url || old.url || '')
    if (article && expected && article.workId !== expected)
      throw new Problem('链接与原作品编号不符', 409)
    if (
      url &&
      expected &&
      ['douyin', 'bilibili'].includes(old.platform) &&
      !new URL(url).pathname.split('/').some((s) => s === expected || s === 'av' + expected)
    )
      throw new Problem('链接与原作品编号不符', 409)
    if (url && old.url && old.url !== url && source !== 'manual') {
      this.event(id, source, '新链接与原凭据冲突，请人工核实')
      return
    }
    if (!url && !link.workId && !published) return
    if (
      old.url === url &&
      (!link.workId || old.workId === link.workId) &&
      (!published || old.published === published)
    )
      return
    atomic(this.db, () => {
      this.db
        .prepare(
          'UPDATE delivery_meta SET workId=coalesce(?,workId),url=coalesce(?,url),source=?,published=coalesce(?,published) WHERE id=?',
        )
        .run(link.workId ?? null, url ?? null, source, published ?? null, id)
      this.event(
        id,
        source,
        [link.workId, url, published && new Date(published).toISOString()].filter(Boolean).join(' · '),
      )
    })
  }
  bound(job: string, p: Platform) {
    const meta = this.forJob(job, p)
    const a = this.account(p, meta.profile)
    const previous = this.db
      .prepare('SELECT generation FROM deliveries WHERE job=? AND platform=?')
      .get(job, p)
    if (!a.session || a.state !== 'connected' || a.generation !== previous?.generation)
      throw new Problem('原账号已断开或身份变化，请核实原账号并新建任务', 409)
    return { ...a, session: a.session, meta }
  }
}
