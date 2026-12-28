import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import type { RemotePost } from './buffer.ts'
import { adapters } from './platforms/index.ts'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { atomic, migrate } from './workspace/db.ts'
import { Ledger, type Target } from './workspace/ledger.ts'
import { Problem } from './workspace/errors.ts'
export { Problem }
import {
  catalog,
  type Account,
  type Platform,
  type Draft,
  type Media,
  type Delivery,
  type Job,
} from './shared.ts'

export class Store {
  db: DatabaseSync
  ledger: Ledger
  constructor(public dir: string) {
    const file = join(dir, 'easy-geo.sqlite'),
      existed = existsSync(file)
    this.db = new DatabaseSync(file)
    this.ledger = new Ledger(this.db)
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA foreign_keys=ON;
      PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY, state TEXT, message TEXT, updated INTEGER, session TEXT, generation TEXT);
      CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY,name TEXT,kind TEXT,size INTEGER,ext TEXT);
      CREATE TABLE IF NOT EXISTS drafts(kind TEXT PRIMARY KEY, content TEXT);
      CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,created INTEGER,draft TEXT,requestKey TEXT UNIQUE);
      CREATE TABLE IF NOT EXISTS deliveries(job TEXT REFERENCES jobs(id),platform TEXT,generation TEXT,state TEXT,message TEXT,updated INTEGER,PRIMARY KEY(job,platform));
      CREATE INDEX IF NOT EXISTS pending ON deliveries(state, updated);
      CREATE TABLE IF NOT EXISTS buffer_posts(job TEXT,platform TEXT,postId TEXT NOT NULL,
        PRIMARY KEY(job,platform), FOREIGN KEY(job,platform) REFERENCES deliveries(job,platform));
    `)
    try {
      migrate(this.db, dir, existed)
    } catch (e) {
      this.db.close()
      throw e
    }
    for (const p of catalog)
      this.db.prepare("INSERT OR IGNORE INTO accounts VALUES(?, 'offline', '', 0, NULL, NULL)").run(p.id)
  }
  recover() {
    this.db.exec(`
      UPDATE profiles SET state='offline' WHERE state='opening';
      UPDATE schedules SET state='uncertain',message='远端变更期间中断，请先核实',version=version+1 WHERE state='changing';
      UPDATE accounts SET state='offline', message='登录中断，请重试' WHERE state='opening';
      UPDATE deliveries SET state='failed', message='服务中断，尚未提交' WHERE state='preparing';
      UPDATE deliveries SET state='unknown', message='提交期间服务中断，请核实平台记录，避免重复发布' WHERE state='submitting';
      UPDATE deliveries SET state='unknown', message='扫码验证期间服务中断，请核对作品管理，避免重复发布' WHERE state='verifying';
    `)
  }
  accounts() {
    return this.db.prepare('SELECT id,state,message,updated FROM accounts').all() as Account[]
  }
  account(id: Platform) {
    return this.db.prepare('SELECT * FROM accounts WHERE id=?').get(id) as Account & {
      session: string | null
      generation: string | null
    }
  }
  setAccount(id: Platform, state: Account['state'], message = '', session: string | null = null) {
    atomic(this.db, () => {
      if (this.account(id)?.generation) this.ledger.detach(id)
      this.db
        .prepare('UPDATE accounts SET state=?,message=?,updated=?,session=?,generation=? WHERE id=?')
        .run(state, message, Date.now(), session, session ? randomUUID() : null, id)
    })
  }
  refresh(id: Platform, session: string) {
    this.db
      .prepare("UPDATE accounts SET updated=?, session=? WHERE id=? AND state='connected'")
      .run(Date.now(), session, id)
  }
  addMedia(m: Media, ext: string) {
    this.db
      .prepare('INSERT INTO media(id,name,kind,size,ext) VALUES(?,?,?,?,?)')
      .run(m.id, m.name, m.kind, m.size, ext)
  }
  media(ids: string[]) {
    const get = this.db.prepare('SELECT id,name,kind,size FROM media WHERE id=?')
    return ids.map((id) => get.get(id)).filter(Boolean) as Media[]
  }
  file(id: string) {
    const row = this.db.prepare('SELECT ext FROM media WHERE id=?').get(id)
    if (!row) throw new Problem('素材不存在', 404)
    return join(this.dir, 'media', id + row.ext)
  }
  save(d: Draft) {
    this.db
      .prepare('INSERT OR REPLACE INTO drafts(kind,content) VALUES(?,?)')
      .run(d.kind, JSON.stringify(d))
  }
  drafts() {
    return this.db
      .prepare('SELECT content FROM drafts')
      .all()
      .map((row) => JSON.parse(String(row.content)) as Draft)
  }
  job(id: string): Job {
    const row = this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id)
    if (!row) throw new Problem('没有找到任务', 404)
    const deliveries = this.db
      .prepare('SELECT platform,state,message,updated FROM deliveries WHERE job=? ORDER BY rowid')
      .all(id) as Delivery[]
    for (const item of deliveries) {
      const meta = this.db
        .prepare(
          'SELECT id,label,workId,url,review,visibility,published,version,remoteStatus,remoteDue FROM delivery_meta WHERE job=? AND platform=?',
        )
        .get(id, item.platform)
      if (meta) Object.assign(item, meta)
      if (item.platform === 'youtube' && JSON.parse(String(row.draft)).youtubeWeb)
        item.manageUrl = 'https://studio.youtube.com/'
      if (item.state !== 'unknown') continue
      const adapter = adapters[item.platform]
      if (adapter?.provider !== 'buffer' && adapter?.manageUrl) item.manageUrl = adapter.manageUrl
    }
    for (const row of this.db.prepare('SELECT platform,postId FROM buffer_posts WHERE job=?').all(id)) {
      const item = deliveries.find((d) => d.platform === row.platform)
      if (item) item.remoteId = String(row.postId)
    }
    return { id, created: Number(row.created), draft: JSON.parse(String(row.draft)), deliveries }
  }
  history(limit = 50, offset = 0) {
    return this.db
      .prepare('SELECT id FROM jobs ORDER BY rowid DESC LIMIT ? OFFSET ?')
      .all(limit, offset)
      .map((row) => this.job(String(row.id)))
  }
  existing(key: string, d: Draft) {
    const old = this.db.prepare('SELECT id,draft FROM jobs WHERE requestKey=?').get(key)
    if (!old) return
    if (old.draft !== JSON.stringify(d)) throw new Problem('此请求编号已用于另一份内容', 409)
    return this.job(String(old.id))
  }
  create(key: string, d: Draft, target: Target = {}) {
    const id = randomUUID(),
      now = Date.now()
    atomic(this.db, () => {
      this.db
        .prepare('INSERT INTO jobs(id,created,draft,requestKey) VALUES(?,?,?,?)')
        .run(id, now, JSON.stringify(d), key)
      const add = this.db.prepare(
        "INSERT INTO deliveries(job,platform,generation,state,message,updated) VALUES(?,?,?,'queued','',?)",
      )
      for (const p of d.platforms) {
        const web = p === 'youtube' && !!d.youtubeWeb
        const delivery = web ? { ...target, profile: this.ledger.youtubeSlot(d.youtubeWeb!) } : target
        const generation = this.ledger.account(p, delivery.profile).generation
        if (
          web &&
          (generation !== d.youtubeWeb ||
            target.scheduled ||
            (target.profile && target.profile !== delivery.profile))
        )
          throw new Problem('YouTube 网页频道已变更或不支持远程预约，请重新核对', 409)
        add.run(id, p, generation, now)
        this.ledger.attach(id, p, d, delivery)
      }
    })
    return this.job(id)
  }
  pending() {
    return this.db
      .prepare("SELECT job,platform,generation FROM deliveries WHERE state='queued' ORDER BY rowid")
      .all() as { job: string; platform: Platform; generation: string }[]
  }
  mark(id: string, p: Platform, state: Delivery['state'], message = '') {
    this.db
      .prepare('UPDATE deliveries SET state=?,message=?,updated=? WHERE job=? AND platform=?')
      .run(state, message, Date.now(), id, p)
  }
  bufferResult(job: string, p: Platform, post: RemotePost) {
    const [state, message]: [Delivery['state'], string] =
      post.status === 'sent'
        ? ['accepted', 'Buffer 已确认渠道发送成功']
        : post.status === 'error'
          ? ['rejected', 'Buffer 报告发送失败，请在 Buffer 核实后处理']
          : [
              'forwarded',
              {
                sending: '发送中',
                scheduled: '等待发送',
                needs_approval: '等待审批',
                draft: '仍为草稿',
              }[post.status] + '，请查询回执',
            ]
    atomic(this.db, () => {
      this.db.prepare('INSERT OR IGNORE INTO buffer_posts VALUES(?,?,?)').run(job, p, post.id)
      const m = this.ledger.forJob(job, p)
      if (m.state === 'accepted' && post.status !== 'sent') {
        this.ledger.event(
          m.id,
          'buffer',
          '远端状态变化为 ' + post.status + '，保留原发送凭据，请人工核实',
        )
        return
      }
      const due = post.dueAt ? Date.parse(post.dueAt) : null
      this.db
        .prepare('UPDATE delivery_meta SET remoteStatus=?,remoteDue=coalesce(?,remoteDue) WHERE id=?')
        .run(post.status, due, m.id)
      this.mark(
        job,
        p,
        state,
        state === 'accepted' && !post.externalLink && !m.url ? '已发送，链接待补' : message,
      )
      if (m.remoteStatus !== post.status || (due && due !== m.remoteDue))
        this.ledger.event(m.id, 'buffer', [post.status, post.dueAt].filter(Boolean).join(' · '))
      this.db
        .prepare(
          "UPDATE schedules SET state='dispatched',message='',version=version+1 WHERE job=? AND state='uncertain'",
        )
        .run(job)
      this.ledger.proof(
        m.id,
        { url: post.externalLink ?? undefined },
        'buffer',
        post.sentAt ? Date.parse(post.sentAt) : undefined,
      )
    })
  }
  retry(id: string, p: Platform) {
    const account = this.ledger.bound(id, p)
    if (account.meta.scheduled && account.meta.scheduled <= Date.now())
      throw new Problem('远端预约已过期，请新建计划', 409)
    const { changes } = this.db
      .prepare(
        "UPDATE deliveries SET state='queued',message='',updated=?,generation=? WHERE job=? AND platform=? AND state IN ('failed','expired')",
      )
      .run(Date.now(), account.generation, id, p)
    if (!changes) throw new Problem('仅能重试确认未提交的平台', 409)
    return this.job(id)
  }
  cancel(id: string) {
    this.db
      .prepare("UPDATE deliveries SET state='canceled',updated=? WHERE job=? AND state='queued'")
      .run(Date.now(), id)
    return this.job(id)
  }
}
