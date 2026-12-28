import { reviewCopy } from './copy-check.ts'
import { z } from 'zod'
import { atomic, uid, row } from './db.ts'
import { Problem } from './errors.ts'
import { mediaIds, resolved, type Draft } from '../shared.ts'
import { idParams, label, platform, type Context } from './context.ts'
import { generateVariants } from '../ai.ts'
import { articlePreview } from './format.ts'
const revision = z.strictObject({
  content: z.unknown(),
  baseRevisionId: z.uuid().nullable().optional(),
  topic: z.uuid().nullable().optional(),
  title: label.optional(),
  locks: z.array(z.string().trim().min(1).max(2000)).max(50).default([]),
  source: z.string().trim().max(2000).default(''),
})
export function protectedTerms(d: Draft, locks: string[]) {
  const text = [d.title, d.body, d.summary, d.tags.join(' ')].join('\n')
  return locks.filter((v) => {
    if (!/^\d/.test(v)) return !text.includes(v)
    for (let i = text.indexOf(v); i >= 0; i = text.indexOf(v, i + 1)) {
      if (!/[\d.]/.test(text[i - 1] ?? '') && !/\d/.test(text[i + v.length] ?? '')) return false
    }
    return true
  })
}
export function libraryRoutes({ app, store, draft, validate, generator }: Context) {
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
  app.post('/api/revisions/:id/suggest', async (req) => {
    const r = read(idParams.parse(req.params).id)
    const {
      platform: p,
      instruction,
      paragraph,
    } = z
      .strictObject({
        platform,
        instruction: z.string().max(1500).default(''),
        paragraph: z.number().int().min(0).optional(),
      })
      .parse(req.body)
    if (!r.content.platforms.includes(p)) throw new Problem('请选择稿件中的目标平台')
    const current = resolved(r.content, p),
      blocks = current.body.split(/\n\n/)
    if (paragraph !== undefined && !blocks[paragraph]) throw new Problem('段落不存在')
    const brief = [
      r.content.brief,
      instruction,
      r.locks.length ? '必须原样保留以下已有表述 ' + r.locks.join('、') : '',
      paragraph !== undefined ? '仅改写所给段落' : '',
    ]
      .filter(Boolean)
      .join('\n')
    const { draft: proposed } = await generateVariants(
      { ...current, brief, body: paragraph === undefined ? current.body : blocks[paragraph] },
      [p],
      generator,
    )
    const patch = proposed.variants![p]!
    if (paragraph !== undefined) {
      if (!patch.body) throw new Problem('未生成段落')
      blocks[paragraph] = patch.body
    }
    const change = paragraph === undefined ? patch : { body: blocks.join('\n\n') }
    const candidate = draft({
      ...r.content,
      variants: { ...r.content.variants, [p]: { ...r.content.variants?.[p], ...change } },
    })
    const after = resolved(candidate, p)
    if (
      after.original !== current.original ||
      after.biliDeclaration !== current.biliDeclaration ||
      after.csdnDeclaration !== current.csdnDeclaration
    )
      throw new Problem('候选稿改变了声明，已拒绝修改', 422)
    const lost = protectedTerms(after, r.locks)
    if (
      current.kind === 'article' &&
      JSON.stringify(articlePreview(current.body).images.map((i) => i.src)) !==
        JSON.stringify(articlePreview(after.body).images.map((i) => i.src))
    )
      throw new Problem('候选稿改变了插图，请改为分段改稿', 422)
    if (lost.length) throw new Problem('候选稿缺少锁定内容，已保留原稿 · ' + lost.join('、'), 422)
    if (!db.prepare('SELECT id FROM documents WHERE id=? AND head=?').get(r.doc, r.id))
      throw new Problem('改稿期间已有新版本，请重新载入', 409)
    const newNumbers = [
      ...new Set((after.body.match(/\d+(?:\.\d+)?%?/g) ?? []).filter((s) => !current.body.includes(s))),
    ]
    return {
      baseRevisionId: r.id,
      draft: candidate,
      changes: change,
      checks: reviewCopy(current, after),
      newNumbers,
      errors: validate(candidate),
    }
  })
}
