import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { randomUUID, createHash } from 'node:crypto'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { modeFor, resolved, type Draft, type Platform } from '../shared.ts'

export const uid = randomUUID
export function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}
export function atomic<T>(db: DatabaseSync, work: () => T): T {
  const key = 'tx_' + randomUUID().replaceAll('-', '')
  db.exec('SAVEPOINT ' + key)
  try {
    const value = work()
    db.exec('RELEASE ' + key)
    return value
  } catch (e) {
    db.exec('ROLLBACK TO ' + key + '; RELEASE ' + key)
    throw e
  }
}
export function row<T>(db: DatabaseSync, sql: string, ...params: SQLInputValue[]) {
  return db.prepare(sql).get(...params) as T | undefined
}
export function rows<T>(db: DatabaseSync, sql: string, ...params: SQLInputValue[]) {
  return db.prepare(sql).all(...params) as T[]
}
export function migrate(db: DatabaseSync, dir: string, existed: boolean) {
  const v = Number(db.prepare('PRAGMA user_version').get()?.user_version)
  if (v > 1) throw Error('数据库来自更新的 Easy GEO，请升级应用')
  if (v === 1) return
  if (existed) {
    const backup = join(dir, 'before-workspace-' + Date.now() + '.sqlite')
    if (existsSync(backup)) throw Error('备份文件已存在')
    db.prepare('VACUUM INTO ?').run(backup)
  }
  atomic(db, () => {
    db.exec(`
    CREATE TABLE profiles(id TEXT PRIMARY KEY,platform TEXT NOT NULL,label TEXT NOT NULL,state TEXT NOT NULL,
      session TEXT,generation TEXT,updated INTEGER NOT NULL,identity TEXT, UNIQUE(platform,label));
    CREATE TABLE profile_groups(id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE,members TEXT NOT NULL);
    CREATE TABLE delivery_meta(id TEXT PRIMARY KEY,job TEXT NOT NULL,platform TEXT NOT NULL,profile TEXT NOT NULL,
      label TEXT NOT NULL,mode TEXT NOT NULL,payload TEXT NOT NULL,version INTEGER DEFAULT 0,attempt INTEGER DEFAULT 1,
      workId TEXT,url TEXT,source TEXT,review TEXT DEFAULT 'unknown',visibility TEXT DEFAULT 'unknown',
      published INTEGER,remoteStatus TEXT,remoteDue INTEGER,revision TEXT,scheduled INTEGER,signature TEXT,
      UNIQUE(job,platform),FOREIGN KEY(job,platform) REFERENCES deliveries(job,platform));
    CREATE INDEX meta_sig ON delivery_meta(profile,signature);
    CREATE TABLE delivery_events(id INTEGER PRIMARY KEY,delivery TEXT NOT NULL REFERENCES delivery_meta(id),
      attempt INTEGER NOT NULL,at INTEGER NOT NULL,state TEXT NOT NULL,source TEXT NOT NULL,detail TEXT NOT NULL);
    CREATE INDEX event_delivery ON delivery_events(delivery,id);
    CREATE TABLE topics(id TEXT PRIMARY KEY,name TEXT NOT NULL,notes TEXT NOT NULL,created INTEGER NOT NULL);
    CREATE TABLE documents(id TEXT PRIMARY KEY,topic TEXT REFERENCES topics(id),title TEXT NOT NULL,
      kind TEXT NOT NULL,head TEXT NOT NULL,updated INTEGER NOT NULL,archived INTEGER DEFAULT 0);
    CREATE TABLE revisions(id TEXT PRIMARY KEY,doc TEXT REFERENCES documents(id),parent TEXT,created INTEGER NOT NULL,
      content TEXT NOT NULL,locks TEXT NOT NULL,source TEXT NOT NULL);
    CREATE INDEX revision_doc ON revisions(doc,created);
    CREATE TABLE media_digests(id TEXT PRIMARY KEY REFERENCES media(id) ON DELETE CASCADE,hash TEXT NOT NULL);
    CREATE TABLE batches(id TEXT PRIMARY KEY,requestKey TEXT UNIQUE NOT NULL,fingerprint TEXT NOT NULL,created INTEGER NOT NULL);
    CREATE TABLE schedules(id TEXT PRIMARY KEY,batch TEXT REFERENCES batches(id),profile TEXT NOT NULL,
      platform TEXT NOT NULL,label TEXT NOT NULL,generation TEXT NOT NULL,draft TEXT NOT NULL,
      executor TEXT NOT NULL,zone TEXT NOT NULL,due INTEGER NOT NULL,state TEXT NOT NULL,
      version INTEGER DEFAULT 1,job TEXT UNIQUE REFERENCES jobs(id),message TEXT DEFAULT '',revision TEXT,
      created INTEGER NOT NULL,signature TEXT NOT NULL);
    CREATE INDEX schedule_time ON schedules(state,due);
    CREATE TABLE timers(id TEXT PRIMARY KEY,next INTEGER NOT NULL,detail TEXT);
    CREATE TRIGGER delivery_log AFTER UPDATE OF state,message ON deliveries
    WHEN OLD.state<>NEW.state OR OLD.message<>NEW.message
    BEGIN
      UPDATE delivery_meta SET version=version+1,attempt=attempt+CASE WHEN NEW.state='queued' THEN 1 ELSE 0 END
        WHERE job=NEW.job AND platform=NEW.platform;
      INSERT INTO delivery_events(delivery,attempt,at,state,source,detail)
        SELECT id,attempt,NEW.updated,NEW.state,'queue',NEW.message FROM delivery_meta WHERE job=NEW.job AND platform=NEW.platform;
    END;
    `)
    for (const old of db
      .prepare(
        'SELECT d.job,d.platform,d.updated,d.state,j.draft FROM deliveries d JOIN jobs j ON d.job=j.id',
      )
      .all()) {
      const p = String(old.platform) as Platform,
        d = JSON.parse(String(old.draft)) as Draft
      let payload = d,
        mode = 'unknown'
      try {
        payload = resolved(d, p)
        mode = modeFor(p, d.kind)
      } catch {}
      const id = uid()
      db.prepare(
        'INSERT INTO delivery_meta(id,job,platform,profile,label,mode,payload) VALUES(?,?,?,?,?,?,?)',
      ).run(id, old.job, old.platform, old.platform, '历史账号未确认', mode, JSON.stringify(payload))
      db.prepare(
        "INSERT INTO delivery_events(delivery,attempt,at,state,source,detail) VALUES(?,1,?,?,'migration','旧版记录，未回填当前账号')",
      ).run(id, old.updated, old.state)
    }
    for (const old of db.prepare('SELECT content FROM drafts').all()) {
      const d = JSON.parse(String(old.content)) as Draft
      if (!d.body && !d.title && !d.brief && !d.media?.length && !d.platforms?.length) continue
      const doc = uid(),
        rev = uid(),
        now = Date.now()
      db.prepare('INSERT INTO documents(id,title,kind,head,updated) VALUES(?,?,?,?,?)').run(
        doc,
        d.title || '导入的本地草稿',
        d.kind,
        rev,
        now,
      )
      db.prepare("INSERT INTO revisions VALUES(?,?,NULL,?,?,'[]','旧版草稿')").run(
        rev,
        doc,
        now,
        old.content,
      )
    }
    if (db.prepare('PRAGMA foreign_key_check').get()) throw Error('数据库关联检查失败')
    db.exec('PRAGMA user_version=1')
  })
}
