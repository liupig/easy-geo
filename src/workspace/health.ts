import { z } from 'zod'
import type { Page } from 'playwright-core'
import { site, type Platform } from '../shared.ts'
import { type Context, platform, label } from './context.ts'
import { rows, row } from './db.ts'
import type { Profile } from './contracts.ts'
import { Problem } from './errors.ts'
import { Expired } from '../platforms/tools.ts'

export async function readIdentity(page: Page, p: Platform) {
  const patterns: Partial<Record<Platform, RegExp>> = {
    bilibili: /^https:\/\/space\.bilibili\.com\/(\d+)\/?$/,
    zhihu: /^https:\/\/www\.zhihu\.com\/people\/([\w-]+)\/?$/,
    weibo: /^https:\/\/weibo\.com\/u\/(\d+)\/?$/,
    juejin: /^https:\/\/juejin\.cn\/user\/(\d+)\/?$/,
    csdn: /^https:\/\/(?:blog|i)\.csdn\.net\/([\w-]+)\/?$/,
    xiaohongshu: /^https:\/\/www\.xiaohongshu\.com\/user\/profile\/([\da-f]+)\/?$/i,
  }
  const pattern = patterns[p]
  if (!pattern) return
  const links = await page
    .locator(
      'header a:has(img),[class*="user-menu"] [class*="avatar"] a,header a[class*="avatar"],[data-testid="user-menu"] a',
    )
    .evaluateAll((nodes) => nodes.map((n) => (n as HTMLAnchorElement).href))
    .catch(() => [])
  const ids = new Set(
    links.flatMap((href) => {
      const m = href.split(/[?#]/)[0].match(pattern)
      return m ? [m[1]] : []
    }),
  )
  if (ids.size === 1) return [...ids][0].slice(0, 100)
}
type Identity = { observed: string; note: string }
export function remember(store: Context['store'], p: Platform, id: string, observed?: string) {
  if (!observed) return
  const { db, ledger } = store
  const generation = ledger.account(p, id).generation
  if (!generation) return
  const existing = row<Identity>(
    db,
    'SELECT * FROM account_names WHERE profile=? AND generation=?',
    id,
    generation,
  )
  if (existing?.observed && existing.observed !== observed)
    throw new Expired('创作页账号身份变化，请重新连接')
  db.prepare(
    "INSERT INTO account_names VALUES(?,?,?,'') ON CONFLICT(profile) DO UPDATE SET generation=excluded.generation,observed=excluded.observed,note=CASE WHEN account_names.generation=excluded.generation THEN account_names.note ELSE '' END",
  ).run(id, generation, observed)
}
export function healthRoutes({ app, store: { db, ledger } }: Context) {
  db.exec(
    `CREATE TABLE IF NOT EXISTS account_names(profile TEXT PRIMARY KEY,generation TEXT,observed TEXT,note TEXT)`,
  )
  app.post('/api/account-health/label', (req) => {
    const x = z
      .strictObject({ platform, profile: label, note: z.string().trim().max(80) })
      .parse(req.body)
    const a = ledger.account(x.platform, x.profile)
    if (!a.generation) throw new Problem('请先连接账号')
    db.prepare(
      "INSERT INTO account_names VALUES(?,?,'',?) ON CONFLICT(profile) DO UPDATE SET generation=excluded.generation,note=excluded.note,observed=CASE WHEN account_names.generation=excluded.generation THEN account_names.observed ELSE '' END",
    ).run(x.profile, a.generation, x.note)
    return { saved: true }
  })
  app.get('/api/account-health', () => {
    const profiles = [
      ...ledger.profiles(),
      ...rows<Profile>(
        db,
        "SELECT id,id AS platform,'默认账号' AS label,state,updated FROM accounts WHERE state<>'connected' AND (state<>'offline' OR message<>'')",
      ).map((a) => ({ ...a, primary: true })),
    ]
    const values = profiles.map((a) => {
      const account = ledger.account(a.platform, a.id)
      const info = row<Identity>(
        db,
        'SELECT observed,note FROM account_names WHERE profile=? AND generation=?',
        a.id,
        account.generation,
      )
      const observed =
        info?.observed ||
        (site(a.platform).provider === 'buffer' && a.primary && a.state === 'connected' ? a.label : '')
      const counts = db
        .prepare(
          `SELECT count(*) FILTER(WHERE d.state='unknown') pending,count(*) FILTER(WHERE d.state IN ('failed','expired','rejected') AND d.updated>?) failed FROM delivery_meta m JOIN deliveries d USING(job,platform) WHERE m.profile=?`,
        )
        .get(Date.now() - 86400000, a.id)!
      const paused = db
        .prepare("SELECT count(*) n FROM schedules WHERE profile=? AND state IN ('paused','uncertain')")
        .get(a.id)!.n
      const alerts: string[] = []
      if (a.state !== 'connected')
        alerts.push(
          a.state === 'expired' ? '登录已过期' : a.state === 'opening' ? '正在登录' : '连接失败',
        )
      else if (Date.now() - a.updated > 7 * 86400000) alerts.push('超过 7 天未更新连接')
      if (counts.pending) alerts.push(counts.pending + ' 条投稿待核实')
      if (counts.failed) alerts.push('24 小时内 ' + counts.failed + ' 条失败')
      if (paused) alerts.push(paused + ' 条计划需处理')
      return { ...a, observed, note: info?.note || '', alerts }
    })
    for (const a of values)
      if (
        a.observed &&
        values.some((b) => b !== a && a.platform === b.platform && a.observed === b.observed)
      )
        a.alerts.push('疑似重复绑定')
    return values.sort((a, b) => b.alerts.length - a.alerts.length)
  })
}
