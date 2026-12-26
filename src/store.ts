import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import {
  catalog,
  type Account,
  type Platform,
  type Draft,
  type Media,
  type Delivery,
  type Job,
} from './shared.ts'

export class Problem extends Error {
  constructor(
    message: string,
    public statusCode = 400,
  ) {
    super(message)
  }
}
export class Store {
  db: DatabaseSync
  constructor(public dir: string) {
    this.db = new DatabaseSync(join(dir, 'easy-geo.sqlite'))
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
    `)
    for (const p of catalog)
      this.db.prepare("INSERT OR IGNORE INTO accounts VALUES(?, 'offline', '', 0, NULL, NULL)").run(p.id)
  }
  recover() {
    this.db.exec(`
      UPDATE accounts SET state='offline', message='登录中断，请重试' WHERE state='opening';
      UPDATE deliveries SET state='failed', message='服务中断，尚未提交' WHERE state='preparing';
      UPDATE deliveries SET state='unknown', message='提交期间服务中断，请核实平台记录，避免重复发布' WHERE state='submitting';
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
    this.db
      .prepare('UPDATE accounts SET state=?,message=?,updated=?,session=?,generation=? WHERE id=?')
      .run(state, message, Date.now(), session, session ? randomUUID() : null, id)
  }
  refresh(id: Platform, session: string) {
    this.db
      .prepare("UPDATE accounts SET updated=?, session=? WHERE id=? AND state='connected'")
      .run(Date.now(), session, id)
  }
  addMedia(m: Media, ext: string) {
    this.db.prepare('INSERT INTO media VALUES(?,?,?,?,?)').run(m.id, m.name, m.kind, m.size, ext)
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
    this.db.prepare('INSERT OR REPLACE INTO drafts VALUES(?,?)').run(d.kind, JSON.stringify(d))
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
  create(key: string, d: Draft) {
    const id = randomUUID(),
      now = Date.now()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db.prepare('INSERT INTO jobs VALUES(?,?,?,?)').run(id, now, JSON.stringify(d), key)
      const add = this.db.prepare("INSERT INTO deliveries VALUES(?,?,?,'queued','',?)")
      for (const p of d.platforms) add.run(id, p, this.account(p).generation, now)
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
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
  retry(id: string, p: Platform) {
    const account = this.account(p)
    if (account.state !== 'connected') throw new Problem('请先登录该平台')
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
