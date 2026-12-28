import { Temporal } from '@js-temporal/polyfill'
import { z } from 'zod'
import { atomic, digest, row, rows, uid } from './db.ts'
import { Problem } from './errors.ts'
import { idParams, keySchema, label, platform, type Context } from './context.ts'
import { issues, mediaIds, modeFor, resolved, site, type Draft, type Platform } from '../shared.ts'
import { existsSync } from 'node:fs'
import type { Schedule } from './contracts.ts'
export function instant(wall: string, zone: string) {
  try {
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(wall)) throw Error()
    return Temporal.PlainDateTime.from(wall).toZonedDateTime(zone, { disambiguation: 'reject' })
      .epochMilliseconds
  } catch {
    throw new Problem('时间无效、重复或不存在，请检查时区并重选')
  }
}
const plan = z.strictObject({
  platform,
  profile: label,
  executor: z.enum(['now', 'buffer', 'local']),
  zone: label,
  localTime: z.string().max(32).optional(),
  content: z.unknown().optional(),
  revision: z.uuid().optional(),
})
const batch = z.strictObject({
  content: z.unknown(),
  targets: z.array(plan).min(1).max(60),
  confirmation: z.string().optional(),
  repeat: z.boolean().default(false),
  recurrence: z
    .strictObject({
      frequency: z.enum(['daily', 'weekly', 'weekdays']),
      count: z.number().int().min(2).max(30),
    })
    .optional(),
  allowConflicts: z.boolean().default(false),
})
type Stored = Schedule & { draft: string; generation: string; signature: string }
export class Calendar {
  constructor(private ctx: Context) {}
  tick(now = Date.now()) {
    const { store, queue } = this.ctx
    if (queue.stopping) return
    const { db, ledger } = store
    for (const s of rows<Stored>(
      db,
      "SELECT * FROM schedules WHERE state='planned' AND (executor<>'local' OR due<=?) ORDER BY due LIMIT 100",
      now,
    )) {
      atomic(db, () => {
        if (
          !db
            .prepare(
              "UPDATE schedules SET state='claimed',version=version+1 WHERE id=? AND version=? AND state='planned'",
            )
            .run(s.id, s.version).changes
        )
          return
        function pause(message: string) {
          db.prepare("UPDATE schedules SET state='paused',message=? WHERE id=?").run(message, s.id)
        }
        const account = ledger.account(s.platform, s.profile)
        if (account.generation !== s.generation || !account.session || account.state !== 'connected')
          return pause('绑定账号已变化，请重新确认')
        if (
          (s.executor === 'buffer' && s.due <= now) ||
          (s.executor !== 'buffer' && now - s.due > 300000)
        )
          return pause('已错过执行时间，请重新安排')
        const d: Draft = JSON.parse(s.draft)
        const dup = ledger.duplicate(d, s.platform, s.profile)
        if (dup && !['accepted', 'drafted', 'planned'].includes(dup.state))
          return pause('存在未核实的相同投稿，请检查后重新安排')
        const problem = this.check(d, s.platform, s.profile)
        if (problem.length || ledger.signature(d, s.platform) !== s.signature)
          return pause(problem[0] || '稿件发生变化')
        const job = store.create('plan_' + s.id, d, {
          profile: s.profile,
          label: s.label,
          revision: s.revision ?? undefined,
          scheduled: s.executor === 'buffer' ? s.due : undefined,
        })
        if (s.message) ledger.event(ledger.forJob(job.id, s.platform).id, 'manual', s.message)
        db.prepare("UPDATE schedules SET state='dispatched',message='',job=? WHERE id=?").run(
          job.id,
          s.id,
        )
      })
    }
    queue.pump()
  }
  check(d: Draft, p: Platform, profile: string) {
    const { store } = this.ctx,
      a = store.ledger.account(p, profile)
    return issues(
      d,
      [
        {
          id: p,
          state: a.state === 'connected' ? 'connected' : 'offline',
          message: '',
          updated: a.updated,
        },
      ],
      store.media(mediaIds(d)).filter((m) => existsSync(store.file(m.id))),
    )
  }
  routes() {
    const { store, queue, app, draft } = this.ctx,
      { db, ledger } = store
    const list = (from = 0, to = 8640000000000000, batchId?: string, limit = -1, offset = 0) =>
      rows<Schedule>(
        db,
        `SELECT s.id,s.batch,s.profile,s.platform,s.label,s.executor,s.zone,s.due,s.version,s.job,s.revision,
      coalesce(nullif(json_extract(s.draft,'$.title'),''),substr(json_extract(s.draft,'$.body'),1,80)) title,
      CASE WHEN s.state='dispatched' AND d.state='forwarded' AND m.remoteStatus='scheduled' THEN
        CASE WHEN m.remoteDue=s.due THEN 'reserved' ELSE 'mismatch' END
        WHEN s.state='dispatched' THEN d.state ELSE s.state END state,
      CASE WHEN s.message<>'' THEN s.message ELSE coalesce(d.message,'') END message,m.remoteDue,m.remoteStatus status
      FROM schedules s LEFT JOIN deliveries d ON s.job=d.job LEFT JOIN delivery_meta m ON s.job=m.job
      WHERE s.due>=? AND s.due<? ${batchId ? 'AND s.batch=?' : ''} ORDER BY s.due ASC,s.id ASC LIMIT ? OFFSET ?`,
        from,
        to,
        ...(batchId ? [batchId] : []),
        limit,
        offset,
      )
    app.get('/api/schedules', (req) => {
      const { from, to, limit, offset } = z
        .object({
          from: z.coerce.number().optional(),
          to: z.coerce.number().optional(),
          limit: z.coerce.number().int().min(1).max(2000).optional(),
          offset: z.coerce.number().int().min(0).optional(),
        })
        .parse(req.query)
      return list(from, to, undefined, limit, offset)
    })
    function clashes(profile: string, due: number, ignore = new Set<string>()) {
      return rows<{ id: string; due: number }>(
        db,
        `SELECT s.id,coalesce(m.remoteDue,s.due) due FROM schedules s LEFT JOIN deliveries d ON d.job=s.job AND d.platform=s.platform LEFT JOIN delivery_meta m ON m.job=s.job AND m.platform=s.platform
        WHERE s.profile=? AND (s.state IN ('planned','claimed','changing','uncertain') OR (s.state='dispatched' AND d.state IN ('queued','preparing','submitting','verifying','forwarded','unknown'))) AND abs(coalesce(m.remoteDue,s.due)-?)<300000 ORDER BY due,s.id`,
        profile,
        due,
      ).filter((s) => !ignore.has(s.id))
    }
    app.post('/api/schedules/bulk', (req) => {
      const x = z
        .strictObject({
          items: z
            .array(z.strictObject({ id: z.uuid(), version: z.number().int() }))
            .min(1)
            .max(100),
          days: z.number().int().min(-365).max(365).optional(),
          action: z.enum(['cancel', 'move']),
          confirmation: z.string().optional(),
        })
        .parse(req.body)
      return atomic(db, () => {
        const skip = new Set(x.items.map((i) => i.id))
        if (skip.size !== x.items.length) throw new Problem('计划不可重复')
        const changes = x.items.map((i) => {
          const s = row<Stored>(db, 'SELECT * FROM schedules WHERE id=?', i.id)
          if (
            !s ||
            s.version !== i.version ||
            s.executor !== 'local' ||
            s.job ||
            !['paused', 'planned'].includes(s.state)
          )
            throw new Problem('计划已更新或不支持批量调整，请刷新', 409)
          let due = s.due
          if (x.action === 'move') {
            if (!x.days) throw new Problem('请输入非零的调整天数')
            if (ledger.account(s.platform, s.profile).generation !== s.generation)
              throw new Problem('绑定账号已经变化', 409)
            const wall = Temporal.Instant.fromEpochMilliseconds(due)
              .toZonedDateTimeISO(s.zone)
              .toPlainDateTime()
              .add({ days: x.days })
            due = instant(wall.toString({ smallestUnit: 'second' }), s.zone)
            if (due <= Date.now()) throw new Problem('调整后含有过去的时间')
            if (clashes(s.profile, due, skip).length)
              throw new Problem(s.label + ' 与其他计划相隔不足 5 分钟', 409)
          }
          return { ...i, profile: s.profile, label: s.label, from: s.due, due }
        })
        if (
          x.action === 'move' &&
          changes.some((i, n) =>
            changes
              .slice(n + 1)
              .some((j) => i.profile === j.profile && Math.abs(i.due - j.due) < 300000),
          )
        )
          throw new Problem('同一账号的计划间隔不足 5 分钟', 409)
        const confirmation = digest([x.action, changes])
        if (!x.confirmation) return { changes, confirmation }
        if (x.confirmation !== confirmation) throw new Problem('请重新预览调整结果', 409)
        for (const i of changes)
          db.prepare(
            "UPDATE schedules SET due=?,state=?,version=version+1,message='' WHERE id=? AND version=?",
          ).run(i.due, x.action === 'cancel' ? 'canceled' : 'planned', i.id, i.version)
        return { changes, confirmation }
      })
    })
    const prepare = (input: z.infer<typeof batch>) => {
      const profiles = new Set<string>()
      if (input.targets.length * (input.recurrence?.count ?? 1) > 120)
        throw new Problem('单批最多安排 120 个目标')
      const items = input.targets.flatMap((x) => {
        if (profiles.has(x.profile)) throw new Problem('同一批不能重复选择同一账号')
        profiles.add(x.profile)
        const p = x.platform,
          a = ledger.account(p, x.profile)
        const d = draft(x.content ?? input.content)
        if (!d.platforms.includes(p)) throw new Problem('账号平台未在稿件中选择')
        const payload = resolved(d, p),
          errors = this.check(payload, p, x.profile)
        if (errors.length || !a.generation || !a.session) throw new Problem(errors[0] || '账号不可用')
        if (x.revision) {
          const item = db.prepare('SELECT content FROM revisions WHERE id=?').get(x.revision)
          if (!item || digest(resolved(draft(JSON.parse(String(item.content))), p)) !== digest(payload))
            throw new Problem('定稿不匹配，请重新保存')
        }
        const due = x.executor === 'now' ? 0 : instant(x.localTime ?? '', x.zone)
        if (x.executor !== 'now' && due <= Date.now()) throw new Problem('请选择未来时间')
        if (x.executor === 'buffer' && site(p).provider !== 'buffer')
          throw new Problem('此平台不支持远端预约')
        const dup = ledger.duplicate(payload, p, x.profile)
        const signature = ledger.signature(payload, p)
        if (
          dup &&
          [
            'preparing',
            'queued',
            'submitting',
            'verifying',
            'unknown',
            'forwarded',
            'uncertain',
            'changing',
          ].includes(dup.state)
        )
          throw new Problem('已有相同内容执行中或待核实，请查看原记录 ' + dup.job, 409)
        const recurrence = input.recurrence
        if (recurrence && x.executor !== 'local') throw new Problem('循环计划仅支持本机定时')
        let wall = recurrence ? Temporal.PlainDateTime.from(x.localTime!) : undefined
        if (wall && recurrence?.frequency === 'weekdays' && wall.dayOfWeek > 5)
          throw new Problem('首次执行时间须为周一至周五')
        return Array.from({ length: recurrence?.count ?? 1 }, (_, n) => {
          if (n && wall) {
            do {
              wall = wall.add({ days: recurrence?.frequency === 'weekly' ? 7 : 1 })
            } while (recurrence?.frequency === 'weekdays' && wall.dayOfWeek > 5)
          }
          const at = wall ? instant(wall.toString({ smallestUnit: 'second' }), x.zone) : due
          return {
            conflicts: at ? clashes(x.profile, at) : [],
            platform: p,
            profile: x.profile,
            label: a.label,
            generation: a.generation,
            mode: modeFor(p, payload.kind),
            payload,
            due: at,
            executor: x.executor,
            zone: x.zone,
            revision: x.revision ?? null,
            signature,
            duplicate: dup?.job ?? null,
          }
        })
      })
      const confirmation = digest(items)
      return { items, confirmation }
    }
    app.post('/api/dispatches/preview', (req) => {
      const { items, confirmation } = prepare(batch.parse(req.body))
      return { items: items.map(({ generation, signature, ...i }) => i), confirmation }
    })
    app.post('/api/dispatches', (req) => {
      const key = keySchema.parse(req.headers['idempotency-key']),
        x = batch.parse(req.body),
        fingerprint = digest(x)
      const batchId = atomic(db, () => {
        const old = row<{ id: string; fingerprint: string }>(
          db,
          'SELECT id,fingerprint FROM batches WHERE requestKey=?',
          key,
        )
        if (old) {
          if (old.fingerprint !== fingerprint) throw new Problem('请求编号冲突', 409)
          return old.id
        }
        const { items, confirmation } = prepare(x)
        if (!x.confirmation || confirmation !== x.confirmation)
          throw new Problem('请重新预览并确认账号和时间', 409)
        if (!x.allowConflicts && items.some((i) => i.conflicts.length))
          throw new Problem('同一账号有间隔不足 5 分钟的计划，请重新确认', 409)
        if (!x.repeat && items.some((i) => i.duplicate))
          throw new Problem('发现相同内容，请核实后明确确认重发', 409)
        const id = uid(),
          now = Date.now()
        db.prepare('INSERT INTO batches VALUES(?,?,?,?)').run(id, key, fingerprint, now)
        const insert = db.prepare(
          `INSERT INTO schedules(id,batch,profile,platform,label,generation,draft,executor,zone,due,state,revision,created,signature) VALUES(?,?,?,?,?,?,?,?,?,?,'planned',?,?,?)`,
        )
        for (const i of items) {
          const schedule = uid()
          insert.run(
            schedule,
            id,
            i.profile,
            i.platform,
            i.label,
            i.generation,
            JSON.stringify(i.payload),
            i.executor,
            i.zone,
            i.due || now,
            i.revision,
            now,
            i.signature,
          )
          if (i.duplicate)
            db.prepare('UPDATE schedules SET message=? WHERE id=?').run(
              '已确认重发，原记录 ' + i.duplicate,
              schedule,
            )
        }
        return id
      })
      this.tick()
      return { id: batchId, items: list(undefined, undefined, batchId) }
    })
    const change = async (id: string, version: number, when?: { localTime: string; zone: string }) => {
      const s = row<Stored>(db, 'SELECT * FROM schedules WHERE id=?', id)
      if (!s || s.version !== version) throw new Problem('日历已变化，请刷新', 409)
      const due = when ? instant(when.localTime, when.zone) : null
      if (due !== null && due <= Date.now()) throw new Problem('请选择未来时间')
      if (due && clashes(s.profile, due, new Set([s.id])).length)
        throw new Problem('该账号在前后 5 分钟内已有计划，请选择其他时间', 409)
      if (s.state === 'dispatched' && s.job && s.executor === 'buffer') {
        const p = s.platform,
          job = s.job,
          d = store.job(job).deliveries[0],
          a = ledger.bound(job, p)
        if (
          queue.busy.has(p) ||
          d.state !== 'forwarded' ||
          !d.remoteId ||
          a.meta.remoteStatus !== 'scheduled'
        )
          throw new Problem('请核实远端预约状态', 409)
        db.prepare(
          "UPDATE schedules SET state='changing',version=version+1,message='正在核对远端操作' WHERE id=?",
        ).run(id)
        queue.busy.add(p)
        try {
          const result = await queue.buffer.reschedule(a.session, d.remoteId, due)
          atomic(db, () => {
            if (result) store.bufferResult(job, p, result)
            else store.mark(job, p, 'canceled', 'Buffer 已确认撤销预约')
            db.prepare("UPDATE schedules SET state=?,due=?,zone=?,message='' WHERE id=?").run(
              due ? 'dispatched' : 'canceled',
              due ?? s.due,
              when?.zone ?? s.zone,
              id,
            )
          })
        } catch (e) {
          db.prepare(
            "UPDATE schedules SET state='uncertain',message='远端变更未确认，原预约仍可能执行，请核实' WHERE id=?",
          ).run(id)
          throw e
        } finally {
          queue.busy.delete(p)
          queue.pump()
        }
      } else {
        if (!['planned', 'paused'].includes(s.state) || s.job)
          throw new Problem('任务已领取，请核对发布记录', 409)
        if (when && s.generation !== ledger.account(s.platform, s.profile).generation)
          throw new Problem('账号变化，请重新创建计划', 409)
        db.prepare(
          "UPDATE schedules SET state=?,due=?,zone=?,version=version+1,message='',executor=CASE WHEN executor='buffer' THEN 'buffer' ELSE 'local' END WHERE id=? AND version=?",
        ).run(due ? 'planned' : 'canceled', due ?? s.due, when?.zone ?? s.zone, id, version)
      }
      return list()
    }
    app.patch('/api/schedules/:id', (req) => {
      const x = z
        .strictObject({ version: z.number().int(), localTime: label, zone: label })
        .parse(req.body)
      return change(idParams.parse(req.params).id, x.version, x)
    })
    app.post('/api/schedules/:id/cancel', (req) =>
      change(
        idParams.parse(req.params).id,
        z.object({ version: z.number().int() }).parse(req.body).version,
      ),
    )
  }
}
