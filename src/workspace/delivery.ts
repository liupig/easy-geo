import { z } from 'zod'
import { site, modeFor, mediaIds, resolved } from '../shared.ts'
import { adapters } from '../platforms/index.ts'
import { atomic, rows } from './db.ts'
import { Problem } from './errors.ts'
import { idParams, when, type Context } from './context.ts'
import { checkLink } from './work-link.ts'
import { channelsWorkId } from '../platforms/channelsEvidence.ts'

export function deliveryRoutes({ app, store, queue, draft, validate }: Context) {
  const { db, ledger } = store
  const detail = (id: string) => {
    const m = ledger.get(id)
    const { signature, ...view } = m as typeof m & { signature?: string }
    const adapter = adapters[m.platform]
    return {
      ...view,
      manageUrl:
        m.platform === 'youtube' && m.payload.youtubeWeb
          ? 'https://studio.youtube.com/'
          : adapter.provider === 'buffer'
            ? 'https://publish.buffer.com/'
            : adapter.manageUrl || adapter.url.split('?')[0],
      events: db.prepare('SELECT * FROM delivery_events WHERE delivery=? ORDER BY id DESC').all(id),
    }
  }
  app.get('/api/deliveries/:id', (req) => detail(idParams.parse(req.params).id))
  async function reconcile(id: string) {
    const m = ledger.get(id)
    const candidate = checkLink(m.platform, m.workId, m.url)
    if (!['accepted', 'unknown', 'forwarded', 'rejected', 'drafted'].includes(m.state))
      throw new Problem('当前阶段不支持核实', 409)
    const p = m.platform
    if (
      site(p).provider === 'buffer' &&
      store.job(m.job).deliveries.find((x) => x.platform === p)?.remoteId
    ) {
      await queue.sync(m.job, p)
    } else if (
      site(p).provider === 'articleApi' &&
      m.workId &&
      m.url &&
      ['accepted', 'unknown'].includes(m.state)
    ) {
      const account = ledger.bound(m.job, p)
      const visible = await queue.articles
        .inspect(p, account.session, m.payload, m.workId, m.url)
        .catch(() => false)
      if (ledger.get(id).version !== m.version) throw new Problem('记录已更新，请刷新', 409)
      if (visible) {
        atomic(db, () => {
          db.prepare("UPDATE delivery_meta SET visibility='public' WHERE id=?").run(id)
          if (m.state === 'unknown') store.mark(m.job, p, 'accepted', '已核实文章正文和编号')
          ledger.event(id, 'platform', '免登录核对作品链接、编号和正文成功')
        })
      } else ledger.event(id, 'platform', '公开正文与投稿尚未核对一致，请在平台确认')
    } else if (
      candidate &&
      queue.driver.inspect &&
      m.mode !== 'draft' &&
      ['accepted', 'unknown'].includes(m.state)
    ) {
      const result = await queue.driver.inspect(p, candidate.workId, m.payload, candidate.url)
      if (ledger.get(id).version !== m.version) throw new Problem('记录已更新，请刷新', 409)
      if (result && result.workId === candidate.workId && result.url === candidate.url) {
        atomic(db, () => {
          ledger.proof(id, { ...result, url: m.url || result.url }, 'platform')
          db.prepare("UPDATE delivery_meta SET visibility='public' WHERE id=?").run(id)
          if (m.state === 'unknown') store.mark(m.job, p, 'accepted', '已按作品编号核实')
          ledger.event(id, 'platform', '已通过公开作品页核对编号')
        })
      } else ledger.event(id, 'platform', '未能确认公开可见，保留原状态')
    } else ledger.event(id, 'local', '缺少可查询的远端编号，请打开官方后台核对后补录')
    return detail(id)
  }
  app.post('/api/deliveries/:id/reconcile', (req) => reconcile(idParams.parse(req.params).id))
  const audit = () => {
    const summary = db
      .prepare(
        `SELECT m.platform,count(*) total,
      count(*) FILTER(WHERE d.state='accepted') accepted,
      count(*) FILTER(WHERE m.url IS NOT NULL) links,
      count(*) FILTER(WHERE m.visibility='public') visible,
      count(*) FILTER(WHERE d.state='unknown') uncertain
      FROM delivery_meta m JOIN deliveries d USING(job,platform)
      WHERE m.mode<>'draft' AND d.state IN ('accepted','unknown','rejected','forwarded')
      GROUP BY m.platform ORDER BY uncertain DESC,total DESC`,
      )
      .all()
    const ids = rows<{
      id: string
      platform: import('../shared.ts').Platform
      workId: string | null
      url: string | null
      remoteId: string | null
    }>(
      db,
      `SELECT m.id,m.platform,m.workId,m.url,b.postId AS remoteId FROM delivery_meta m JOIN deliveries d USING(job,platform) LEFT JOIN buffer_posts b USING(job,platform)
       WHERE m.mode<>'draft' AND d.state IN ('accepted','unknown','forwarded') AND m.visibility='unknown' ORDER BY d.updated DESC`,
    )
    return {
      summary,
      ids: ids
        .filter(
          (m) =>
            m.remoteId ||
            (site(m.platform).provider === 'articleApi' && m.workId && m.url) ||
            checkLink(m.platform, m.workId, m.url),
        )
        .map((i) => i.id),
    }
  }
  app.get('/api/delivery-audit', audit)
  app.post('/api/delivery-audit/check', async (req) => {
    const { ids } = z.strictObject({ ids: z.array(z.uuid()).min(1).max(5) }).parse(req.body)
    const possible = new Set(audit().ids),
      result = []
    for (const id of new Set(ids)) {
      if (!possible.has(id)) throw new Problem('可核实的记录已变化', 409)
      try {
        const m = await reconcile(id)
        result.push({ id, state: m.state, visible: m.visibility === 'public' })
      } catch {
        result.push({ id, state: 'error', visible: false })
      }
    }
    return result
  })
  app.post('/api/deliveries/:id/resolve', (req) => {
    const { id } = idParams.parse(req.params),
      m = ledger.get(id)
    const x = z
      .strictObject({
        version: z.number().int(),
        result: z.enum(['record', 'accepted', 'drafted', 'notSubmitted']),
        reason: z.string().trim().min(2).max(500),
        url: z.string().max(2048).optional(),
        workId: (m.platform === 'channels'
          ? channelsWorkId
          : z.string().regex(/^[\w-]{1,120}$/)
        ).optional(),
        published: when.optional(),
        visibility: z.enum(['unknown', 'public', 'private', 'restricted']).optional(),
        review: z.enum(['unknown', 'pending', 'approved', 'denied']).optional(),
      })
      .parse(req.body)
    if (x.version !== m.version) throw new Problem('回执已发生变化，请刷新后核对', 409)
    if (!['unknown', 'accepted', 'drafted', 'rejected'].includes(m.state))
      throw new Problem('当前阶段不能人工修改', 409)
    if (x.result !== 'record' && m.state !== 'unknown') throw new Problem('已确认的状态不可覆盖', 409)
    if (
      (x.result === 'drafted' && m.mode !== 'draft') ||
      (x.result === 'accepted' && m.mode === 'draft')
    )
      throw new Problem('原操作类型不匹配')
    if (
      x.result === 'notSubmitted' &&
      (m.workId || m.url || x.workId || x.url || x.published || x.visibility === 'public')
    )
      throw new Problem('已有作品凭据，不允许直接重试', 409)
    if (x.result === 'accepted' && !x.workId && !x.url && !m.workId && !m.url)
      throw new Problem('请补充后台核实的作品编号或链接')
    atomic(db, () => {
      // Resolving an unsubmitted workbench upload must also unlock that exact browser attempt.
      if (
        x.result === 'notSubmitted' &&
        m.platform === 'youtube' &&
        m.profile.startsWith('youtube:browser')
      ) {
        const attempt = id + '-' + m.attempt
        const row = db
          .prepare('SELECT result FROM direct_results WHERE id=? AND slot=?')
          .get(attempt, m.profile)
        if (row) {
          const entry = JSON.parse(String(row.result))
          if (entry.url || entry.ids?.length || !['manual', 'unknown', 'failed'].includes(entry.state))
            throw new Problem('官网直连已有作品凭据或仍在处理，请先核对原投稿', 409)
          entry.state = 'failed'
          entry.message = '已核实未提交 · ' + x.reason
          entry.updated = Date.now()
          db.prepare('UPDATE direct_results SET result=?,updated=? WHERE id=?').run(
            JSON.stringify(entry),
            entry.updated,
            attempt,
          )
        }
      }
      if (x.result !== 'record')
        store.mark(
          m.job,
          m.platform,
          x.result === 'notSubmitted' ? 'failed' : x.result,
          '人工核实 · ' + x.reason,
        )
      if (x.published && x.published > Date.now() + 60000) throw new Problem('实际发布时间不能在未来')
      if (x.visibility === 'public' && !x.url && !m.url && !x.workId && !m.workId)
        throw new Problem('确认公开前请填写作品链接或编号')
      ledger.proof(id, { workId: x.workId, url: x.url }, 'manual', x.published)
      db.prepare('UPDATE delivery_meta SET review=?,visibility=? WHERE id=?').run(
        x.review ?? m.review,
        x.visibility ?? m.visibility,
        id,
      )
      ledger.event(id, 'manual', x.reason)
    })
    return detail(id)
  })
  app.post('/api/trial', async (req) => {
    const { content, confirmUpload } = z
      .strictObject({ content: z.unknown(), confirmUpload: z.literal(true) })
      .parse(req.body)
    const d = draft(content),
      p = d.platforms[0]
    if (
      !confirmUpload ||
      d.platforms.length !== 1 ||
      !queue.driver.trial ||
      !['bilibili', 'douyin', 'wechat'].includes(p) ||
      !(p === 'wechat' ? d.kind === 'article' : d.kind === 'video')
    )
      throw new Problem('仅支持单站 B 站或抖音视频、公众号草稿试填')
    const errors = validate(d)
    if (errors.length) throw new Problem(errors.join('，'))
    const a = store.account(p)
    if (!a.session || queue.busy.has(p)) throw new Problem('账号不可用', 409)
    const target = resolved(d, p)
    const started = Date.now()
    let passed = false
    queue.busy.add(p)
    try {
      await queue.driver.trial(
        p,
        a.session,
        target,
        mediaIds(target).map((m) => store.file(m)),
      )
      passed = true
      return { platform: p, mode: modeFor(p, d.kind), submitted: false }
    } finally {
      queue.busy.delete(p)
      queue.pump()
      db.prepare(
        'INSERT OR REPLACE INTO platform_trials(platform,kind,started,finished,passed) VALUES(?,?,?,?,?)',
      ).run(p, d.kind, started, Date.now(), Number(passed))
    }
  })
}
