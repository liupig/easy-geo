import type { Context } from './context.ts'
import { healthRoutes } from './health.ts'
import { coverageRoutes } from './coverage.ts'
import { recoveryRoutes } from './recovery.ts'
import { Calendar } from './calendar.ts'
import { deliveryRoutes } from './delivery.ts'
import { libraryRoutes } from './library.ts'
import { mediaRoutes } from './media.ts'
import { accountRoutes } from './accounts.ts'
import { rows } from './db.ts'
import type { Platform } from '../catalog.ts'

export function workspace(ctx: Context) {
  const calendar = new Calendar(ctx)
  healthRoutes(ctx)
  coverageRoutes(ctx)
  recoveryRoutes(ctx)
  calendar.routes()
  deliveryRoutes(ctx)
  libraryRoutes(ctx)
  mediaRoutes(ctx)
  accountRoutes(ctx)
  let timer: NodeJS.Timeout | undefined, running: Promise<void> | undefined
  const {
    store: { db },
    queue,
  } = ctx
  async function refresh(now: number) {
    for (const d of rows<{ job: string; platform: Platform }>(
      db,
      `SELECT d.job,d.platform FROM deliveries d JOIN delivery_meta m USING(job,platform)
   JOIN buffer_posts b USING(job,platform) LEFT JOIN timers t ON t.id='remote:'||m.id
   WHERE m.scheduled IS NOT NULL AND (d.state='forwarded' OR (d.state='accepted' AND m.url IS NULL AND coalesce(m.published,m.scheduled)>?))
   AND coalesce(t.next,0)<=? ORDER BY coalesce(t.next,0) LIMIT 4`,
      now - 86400000,
      now,
    )) {
      if (queue.busy.has(d.platform)) continue
      const m = ctx.store.ledger.forJob(d.job, d.platform)
      const key = 'remote:' + m.id
      const next = Math.max(now + 300000, (m.remoteDue ?? m.scheduled ?? 0) - 300000)
      const attempts = Number(db.prepare('SELECT detail FROM timers WHERE id=?').get(key)?.detail || 0)
      let misses = attempts + 1
      try {
        await queue.sync(d.job, d.platform)
        const updated = ctx.store.ledger.get(m.id)
        if (updated.remoteStatus !== m.remoteStatus || updated.url !== m.url) misses = 0
      } catch {
        /* 未核实的回执保留原状态 */
      }
      const stop = misses >= 8
      if (stop) ctx.store.ledger.event(m.id, 'buffer', '连续查询没有新证据，已暂停自动查询，可手动核实')
      db.prepare('INSERT OR REPLACE INTO timers VALUES(?,?,?)').run(
        key,
        stop ? 8640000000000000 : next,
        String(misses),
      )
    }
  }
  function tick() {
    try {
      const now = Date.now()
      calendar.tick(now)
      running ??= refresh(now)
        .catch(() => console.error('后台回执查询失败'))
        .finally(() => {
          running = undefined
        })
    } catch {
      console.error('日历扫描失败，请检查本地数据')
    }
  }
  return {
    calendar,
    refresh,
    start() {
      if (timer) return
      tick()
      timer = setInterval(tick, 15000)
      timer.unref()
    },
    async close() {
      clearInterval(timer)
      await running
    },
  }
}
