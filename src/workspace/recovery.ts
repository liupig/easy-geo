import { z } from 'zod'
import { type Context, idParams } from './context.ts'
import { mediaIds } from '../shared.ts'
import { Problem } from './errors.ts'
import { row } from './db.ts'

export function recoveryRoutes({ app, store, draft }: Context) {
  const { db } = store
  db.exec(
    `CREATE TABLE IF NOT EXISTS recoveries(id TEXT PRIMARY KEY,kind TEXT NOT NULL,content TEXT NOT NULL,revision TEXT,updated INTEGER NOT NULL)`,
  )
  app.get('/api/recoveries', () =>
    db
      .prepare(
        "SELECT id,kind,updated,coalesce(nullif(json_extract(content,'$.title'),''),substr(json_extract(content,'$.body'),1,50)) title FROM recoveries ORDER BY updated DESC",
      )
      .all(),
  )
  app.put('/api/recoveries/:id', (req) => {
    const { id } = idParams.parse(req.params)
    const x = z.strictObject({ content: z.unknown(), revision: z.uuid().optional() }).parse(req.body)
    const d = draft(x.content),
      ids = mediaIds(d)
    if (store.media(ids).length !== ids.length) throw new Problem('自动保存失败，部分素材不存在')
    const updated = Date.now()
    db.prepare('INSERT OR REPLACE INTO recoveries VALUES(?,?,?,?,?)').run(
      id,
      d.kind,
      JSON.stringify(d),
      x.revision ?? null,
      updated,
    )
    return { id, updated }
  })
  app.get('/api/recoveries/:id', (req) => {
    const item = row<{ content: string; revision: string | null; updated: number }>(
      db,
      'SELECT * FROM recoveries WHERE id=?',
      idParams.parse(req.params).id,
    )
    if (!item) throw new Problem('恢复记录已清理', 404)
    const content = draft(JSON.parse(item.content))
    return { content, media: store.media(mediaIds(content)), revision: item.revision }
  })
  app.delete('/api/recoveries/:id', (req) => {
    const { id } = idParams.parse(req.params)
    const { updated } = z.object({ updated: z.coerce.number().int().optional() }).parse(req.query)
    if (
      updated &&
      !db.prepare('DELETE FROM recoveries WHERE id=? AND updated=?').run(id, updated).changes
    )
      throw new Problem('恢复记录已变化，请刷新后查看', 409)
    if (!updated) db.prepare('DELETE FROM recoveries WHERE id=?').run(id)
    return { id }
  })
}
