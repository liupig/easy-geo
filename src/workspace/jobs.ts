import { z } from 'zod'
import { atomic, digest } from './db.ts'
import { platform, type Context } from './context.ts'
import { Problem } from '../store.ts'
import { caption, mediaIds, modeFor, specFor, resolved } from '../shared.ts'
export function jobRoutes({ app, store, queue, draft, validate }: Context) {
  // Bind external preflight to the exact payload and connected identities, never the session bytes.
  function snapshot(d: ReturnType<typeof draft>) {
    return digest([
      d,
      d.platforms.map((p) =>
        p === 'youtube' && d.youtubeWeb
          ? store.ledger.account(p, store.ledger.youtubeSlot(d.youtubeWeb)).generation
          : store.account(p).generation,
      ),
    ])
  }
  async function validateNow(d: ReturnType<typeof draft>) {
    const errors = validate(d)
    if (d.youtubeWeb && !errors.length) {
      try {
        if (!queue.webYouTube) throw new Problem('YouTube 网页投稿服务尚未启动')
        await queue.webYouTube.check(d)
      } catch (e) {
        errors.push(e instanceof Problem ? e.message : '无法检查 YouTube 投稿素材')
      }
    }
    return errors
  }
  app.get('/api/drafts', async () => {
    const drafts = store.drafts()
    return { drafts, media: store.media(drafts.flatMap(mediaIds)) }
  })
  app.put('/api/drafts', async (req) => {
    const d = draft(req.body)
    const ids = mediaIds(d)
    if (store.media(ids).length !== ids.length) throw new Problem('部分素材不存在')
    if (d.cover && store.media([d.cover])[0]?.kind !== 'photo') throw new Problem('封面必须是图片')
    store.save(d)
    return d
  })
  app.post('/api/check', async (req) => {
    const d = draft(req.body),
      errors = await validateNow(d)
    return {
      ok: !errors.length,
      snapshot: errors.length ? undefined : snapshot(d),
      duplicates: d.platforms.flatMap((p) => {
        const dup = store.ledger.duplicate(
          d,
          p,
          p === 'youtube' && d.youtubeWeb ? store.ledger.youtubeSlot(d.youtubeWeb) : p,
        )
        return dup ? [{ platform: p, ...dup }] : []
      }),
      errors,
      platforms: d.platforms,
      modes: Object.fromEntries(d.platforms.map((p) => [p, modeFor(p, d.kind)])),
      captions: Object.fromEntries(
        d.platforms
          .filter((p) => specFor(p, d.kind).provider === 'buffer')
          .map((p) => [p, caption(specFor(p, d.kind), resolved(d, p))]),
      ),
      previews: Object.fromEntries(d.platforms.map((p) => [p, resolved(d, p)])),
    }
  })
  app.post('/api/jobs', async (req, rep) => {
    const key = z
      .string()
      .min(8)
      .max(128)
      .regex(/^[a-zA-Z0-9_-]+$/)
      .parse(req.headers['idempotency-key'])
    const d = draft(req.body)
    const old = store.existing(key, d)
    if (old) return old
    const errors = await validateNow(d)
    if (errors.length) throw new Problem(errors.join('，'))
    const revision = z.uuid().optional().parse(req.headers['x-revision-id'])
    if (revision) {
      const r = store.db.prepare('SELECT content FROM revisions WHERE id=?').get(revision)
      if (!r || digest(draft(JSON.parse(String(r.content)))) !== digest(d))
        throw new Problem('内容与定稿不同，请先保存新版本', 409)
    }
    const repeat = req.headers['x-confirm-repeat'] === 'yes'
    const job = atomic(store.db, () => {
      const checked = req.headers['x-checked-draft']
      if (checked !== undefined && checked !== snapshot(d))
        throw new Problem('预检后稿件或账号已改变，请重新预检', 409)
      const duplicates = d.platforms.flatMap((p) => {
        const match = store.ledger.duplicate(
          d,
          p,
          p === 'youtube' && d.youtubeWeb ? store.ledger.youtubeSlot(d.youtubeWeb) : p,
        )
        return match ? [{ p, ...match }] : []
      })
      const busy = duplicates.find((i) => !['accepted', 'drafted', 'planned'].includes(i.state))
      if (busy) throw new Problem('已有相同内容执行中或待核实，请查看原记录 ' + busy.job, 409)
      if (!repeat && duplicates.length)
        throw new Problem('发现相同投稿，请先核实历史记录 ' + duplicates[0].job, 409)
      const job = store.create(key, d, { revision })
      if (repeat)
        for (const dup of duplicates)
          store.ledger.event(
            store.ledger.forJob(job.id, dup.p).id,
            'manual',
            '已确认重复投稿，原记录 ' + dup.job,
          )
      return job
    })
    queue.pump()
    return rep.code(202).send(job)
  })
  app.get('/api/jobs', async (req) => {
    const { limit, offset } = z
      .object({
        limit: z.coerce.number().int().min(1).max(100).default(50),
        offset: z.coerce.number().int().min(0).default(0),
      })
      .parse(req.query)
    return store.history(limit, offset)
  })
  app.get<{ Params: { id: string } }>('/api/jobs/:id', async (req) =>
    store.job(z.uuid().parse(req.params.id)),
  )
  app.post<{ Params: { id: string; platform: string } }>(
    '/api/jobs/:id/retry/:platform',
    async (req) => {
      const job = store.retry(z.uuid().parse(req.params.id), platform.parse(req.params.platform))
      queue.pump()
      return job
    },
  )
  app.post<{ Params: { id: string; platform: string } }>('/api/jobs/:id/sync/:platform', async (req) =>
    queue.sync(z.uuid().parse(req.params.id), platform.parse(req.params.platform)),
  )
  app.post<{ Params: { id: string } }>('/api/jobs/:id/cancel', async (req) =>
    store.cancel(z.uuid().parse(req.params.id)),
  )
}
