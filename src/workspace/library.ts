import { z } from 'zod'
import { atomic, uid, row } from './db.ts'
import { Problem } from './errors.ts'
import { mediaIds, resolved, type Draft } from '../shared.ts'
import { idParams, label, platform, type Context } from './context.ts'
import { articlePreview } from './format.ts'
const revision = z.strictObject({
  content: z.unknown(),
  baseRevisionId: z.uuid().nullable().optional(),
  topic: z.uuid().nullable().optional(),
  title: label.optional(),
  locks: z.array(z.string().trim().min(1).max(2000)).max(50).default([]),
  source: z.string().trim().max(2000).default(''),
})
export function libraryRoutes({ app, store, draft, validate }: Context) {
  const { db } = store
  function read(id: string) {
    const r = row<{ content: string; locks: string; doc: string; id: string }>(
      db,
      'SELECT * FROM revisions WHERE id=?',
      id,
    )
    if (!r) throw new Problem('稿件版本不存在', 404)
    const content = JSON.parse(r.content) as Draft
    return {
      ...r,
      content,
      locks: JSON.parse(r.locks) as string[],
      media: store.media(mediaIds(content)),
    }
  }
  function save(doc: string | null, input: unknown) {
    const x = revision.parse(input),
      d = draft(x.content),
      id = uid(),
      now = Date.now(),
      document = doc ?? uid()
    if (store.media(mediaIds(d)).length !== mediaIds(d).length) throw new Problem('素材已丢失')
    const title = x.title || d.title || d.body.trim().slice(0, 60) || '未命名稿件'
    if (x.topic && !db.prepare('SELECT id FROM topics WHERE id=?').get(x.topic))
      throw new Problem('选题不存在')
    return atomic(db, () => {
      if (!doc)
        db.prepare('INSERT INTO documents(id,topic,title,kind,head,updated) VALUES(?,?,?,?,?,?)').run(
          document,
          x.topic ?? null,
          title,
          d.kind,
          id,
          now,
        )
      else {
        const changed = db
          .prepare(
            'UPDATE documents SET title=?,head=?,updated=?,topic=CASE WHEN ?=1 THEN ? ELSE topic END WHERE id=? AND head=? AND kind=? AND archived=0',
          )
          .run(
            title,
            id,
            now,
            x.topic !== undefined ? 1 : 0,
            x.topic ?? null,
            doc,
            x.baseRevisionId ?? null,
            d.kind,
          )
        if (!changed.changes) throw new Problem('原稿已更新或类型发生变化，请重新载入或另存', 409)
      }
      db.prepare('INSERT INTO revisions VALUES(?,?,?,?,?,?,?)').run(
        id,
        document,
        doc ? (x.baseRevisionId ?? null) : null,
        now,
        JSON.stringify(d),
        JSON.stringify(x.locks),
        x.source,
      )
      return read(id)
    })
  }
  app.get('/api/topics', () => db.prepare('SELECT * FROM topics ORDER BY created DESC').all())
  app.post('/api/topics', (req) => {
    const x = z
        .strictObject({ name: label, notes: z.string().trim().max(10000).default('') })
        .parse(req.body),
      id = uid()
    db.prepare('INSERT INTO topics VALUES(?,?,?,?)').run(id, x.name, x.notes, Date.now())
    return { id, ...x }
  })
  app.get('/api/documents', () =>
    db
      .prepare(
        'SELECT d.*,count(r.id) count FROM documents d JOIN revisions r ON d.id=r.doc GROUP BY d.id ORDER BY d.updated DESC',
      )
      .all(),
  )
  app.post('/api/documents', (req) => save(null, req.body))
  app.post('/api/documents/:id/revisions', (req) => save(idParams.parse(req.params).id, req.body))
  app.post('/api/documents/:id/archive', (req) => {
    const { archived } = z.strictObject({ archived: z.boolean() }).parse(req.body)
    db.prepare('UPDATE documents SET archived=? WHERE id=?').run(
      archived ? 1 : 0,
      idParams.parse(req.params).id,
    )
    return { archived }
  })
  app.get('/api/documents/:id/revisions', (req) =>
    db
      .prepare('SELECT id,doc,parent,created,source FROM revisions WHERE doc=? ORDER BY rowid DESC')
      .all(idParams.parse(req.params).id),
  )
  app.get('/api/revisions/:id', (req) => read(idParams.parse(req.params).id))
  app.get('/api/documents/:id/works', (req) =>
    db
      .prepare(
        'SELECT m.id,m.platform,m.label,m.url,m.workId,d.state,m.revision FROM revisions r JOIN delivery_meta m ON r.id=m.revision JOIN deliveries d ON d.job=m.job AND m.platform=d.platform WHERE r.doc=?',
      )
      .all(idParams.parse(req.params).id),
  )
  app.post('/api/revisions/:id/preview', (req) => {
    const { content } = read(idParams.parse(req.params).id)
    return {
      errors: validate(content),
      platforms: content.platforms.map((p) => ({
        id: p,
        content: resolved(content, p),
        format: content.kind === 'article' ? articlePreview(resolved(content, p).body, p) : undefined,
      })),
    }
  })
  app.post('/api/format', (req) => {
    const x = z
      .strictObject({ body: z.string().max(100000), platform: platform.optional() })
      .parse(req.body)
    return articlePreview(x.body, x.platform)
  })
}
