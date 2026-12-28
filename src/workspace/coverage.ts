import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { catalog, type Kind, type Platform, type Delivery } from '../catalog.ts'
import { formats, networks, type DirectState, type Network } from '../direct/catalog.ts'
import { platform, when, type Context } from './context.ts'
import { rows } from './db.ts'

// Only this workspace's read-only observations supplement real receipts. A new
// delivery or retry supersedes its predecessor, including any local trial.
const observation = z.strictObject({
  platform,
  kind: z.enum(['video', 'photo', 'article', 'post']),
  delivery: z.uuid().optional(),
  attempt: z.number().int().positive().optional(),
  at: when,
  stage: z.enum(['prepared', 'trialFailed', 'published', 'checked', 'paused', 'declaration']),
  note: z.string().trim().min(1).max(220),
})
export type Observation = z.infer<typeof observation>
type Latest = Pick<Delivery, 'state' | 'id' | 'review' | 'visibility' | 'updated'> & {
  attempt: number
  created: number
}
export type CoverageEntry = {
  receipt?: Latest
  check?: Pick<Observation, 'at' | 'stage' | 'note'>
  verified?: { id: string; at: number; note: string }
  direct?: { state: DirectState; updated: number }
}
export type Coverage = Record<string, CoverageEntry>
export function coverageRoutes({ app, store }: Context) {
  const db = store.db
  const file = join(store.dir, 'platform-checks.json')
  db.exec(`CREATE TABLE IF NOT EXISTS platform_trials(
    platform TEXT NOT NULL, kind TEXT NOT NULL, started INTEGER NOT NULL, finished INTEGER NOT NULL,
    passed INTEGER NOT NULL, PRIMARY KEY(platform,kind))`)
  const prior = db.prepare(
    'SELECT 1 FROM delivery_meta m JOIN deliveries d USING(job,platform) JOIN jobs j ON j.id=d.job ' +
      "WHERE m.id=? AND m.platform=? AND m.attempt=? AND json_extract(j.draft,'$.kind')=? AND j.created<=? " +
      "AND d.state='accepted' AND m.review NOT IN ('denied','pending') AND (m.workId IS NOT NULL OR m.url IS NOT NULL)",
  )
  app.get('/api/coverage', () => {
    const items: Coverage = {}
    // Independent of history pagination. Select no titles, copy, account labels or credentials.
    for (const row of rows<Latest & { platform: Platform; kind: Kind }>(
      db,
      "WITH latest AS (SELECT m.id,d.platform,json_extract(j.draft,'$.kind') AS kind,d.state,d.updated,m.attempt,m.review,m.visibility,j.created, " +
        "row_number() OVER(PARTITION BY d.platform,json_extract(j.draft,'$.kind') ORDER BY j.created DESC,j.rowid DESC) AS rn " +
        "FROM deliveries d JOIN jobs j ON j.id=d.job JOIN delivery_meta m ON m.job=d.job AND m.platform=d.platform WHERE d.state<>'canceled') " +
        'SELECT platform,kind,id,state,updated,attempt,review,visibility,created FROM latest WHERE rn=1',
    )) {
      const { platform, kind, ...receipt } = row
      if (catalog.some((p) => p.id === platform && p.kinds.includes(kind)))
        items[platform + '/' + kind] = { receipt }
    }
    for (const row of rows<{ network: Network; format: string; state: DirectState; updated: number }>(
      db,
      "WITH latest AS (SELECT json_extract(result,'$.network') AS network,json_extract(result,'$.format') AS format, " +
        "json_extract(result,'$.state') AS state,updated,row_number() OVER(PARTITION BY json_extract(result,'$.network'), json_extract(result,'$.format') ORDER BY updated DESC,rowid DESC) AS rn " +
        'FROM direct_results) SELECT network,format,state,updated FROM latest WHERE rn=1',
    )) {
      if (
        networks.includes(row.network) &&
        (formats[row.network] as readonly string[]).includes(row.format)
      )
        items['direct/' + row.network + '/' + row.format] = {
          direct: { state: row.state, updated: row.updated },
        }
    }
    let warning = ''
    if (existsSync(file)) {
      try {
        const notes = z
          .array(observation)
          .max(500)
          .parse(JSON.parse(readFileSync(file, 'utf8')))
        for (const { platform, kind, at, stage, delivery, attempt, note } of notes) {
          if (
            !catalog.some((p) => p.id === platform && p.provider === 'browser' && p.kinds.includes(kind))
          )
            continue
          const key = platform + '/' + kind
          const entry = items[key] ?? {}
          const r = entry.receipt
          // A new post has its own outcome. Keep a separately linked verification
          // for the previous work, never as evidence for this new delivery.
          if (
            r &&
            delivery &&
            attempt &&
            delivery !== r.id &&
            (stage === 'published' || stage === 'checked') &&
            at > (entry.verified?.at ?? 0) &&
            prior.get(delivery, platform, attempt, kind, at)
          ) {
            entry.verified = { id: delivery, at, note }
          }
          if (
            r
              ? r.id !== delivery || r.attempt !== attempt || at < r.created
              : delivery || attempt || !['declaration', 'prepared'].includes(stage)
          )
            continue
          if (!entry.check || at > entry.check.at) items[key] = { ...entry, check: { at, stage, note } }
        }
      } catch {
        warning = '本机验收备注读取失败，以下结果仅依据投稿回执。'
      }
    }
    // A trial never upgrades an actual submission. A later delivery or retry
    // takes precedence even if the trial window was still open at that time.
    for (const trial of rows<{
      platform: Platform
      kind: Kind
      started: number
      finished: number
      passed: number
    }>(db, 'SELECT * FROM platform_trials')) {
      const key = trial.platform + '/' + trial.kind
      const entry = items[key] ?? {}
      const r = entry.receipt
      if (r && (r.updated >= trial.started || !['failed', 'unknown'].includes(r.state))) continue
      if (entry.check && entry.check.at >= trial.started) continue
      const action = trial.platform === 'wechat' ? '保存草稿' : '提交'
      items[key] = {
        ...entry,
        check: {
          at: trial.finished,
          stage: trial.passed ? 'prepared' : 'trialFailed',
          note:
            (trial.passed ? '官网试填完成，未自动' + action + '。' : '最近一次试填未完成。') +
            (r?.state === 'unknown' ? '原投稿仍待核实，请勿重复提交。' : ''),
        },
      }
    }
    return { items, warning }
  })
}
