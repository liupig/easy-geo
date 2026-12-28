import { useState } from 'react'
import { site, type Platform } from '../../src/shared.ts'
import { useData, useTask } from './ui.tsx'
import { api } from './api.ts'
type AuditData = {
  summary: {
    platform: Platform
    total: number
    accepted: number
    links: number
    visible: number
    uncertain: number
  }[]
  ids: string[]
}
type Result = { id: string; state: string; visible: boolean }
export function Audit({
  refresh,
  receipt,
}: {
  refresh: () => Promise<void>
  receipt: (id: string) => void
}) {
  const { data, reload, error } = useData<AuditData>('delivery-audit', { summary: [], ids: [] }, 15000),
    t = useTask(),
    [results, show] = useState<Result[]>([])
  const ids = data.ids.filter((id) => !results.some((r) => r.id === id)).slice(0, 5)
  if (!data.summary.length) return error
  return (
    <details className="ws ws-box">
      <summary>
        投稿核验 · 可查询 {data.ids.length} 条 · 待核实{' '}
        {data.summary.reduce((n, m) => n + m.uncertain, 0)} 条
      </summary>
      <div className="ws-stack">
        {error}
        {t.notice}
        {data.summary.map((s) => (
          <div key={s.platform} className="ws-between">
            <b>{site(s.platform).name}</b>
            <span>
              已接收 {s.accepted} · 有链接 {s.links} · 公开 {s.visible} · 待核实 {s.uncertain}
            </span>
          </div>
        ))}
        <div className="ws-row">
          <button
            disabled={!ids.length || t.busy}
            onClick={() =>
              t.run(async () => {
                const r = await api<Result[]>('delivery-audit/check', 'POST', { ids })
                show([...results, ...r])
                await Promise.all([reload(), refresh()])
              })
            }
          >
            查询 {ids.length} 条官方回执或公开作品页
          </button>
          {!!results.length && (
            <button disabled={t.busy} onClick={() => show([])}>
              重置本次核验
            </button>
          )}
        </div>
        {results.map((i) => (
          <button key={i.id} onClick={() => receipt(i.id)}>
            {i.id.slice(0, 8)} ·{' '}
            {i.state === 'error' ? '查询失败' : i.visible ? '已核实公开' : '查看最新回执'}
          </button>
        ))}
      </div>
    </details>
  )
}
