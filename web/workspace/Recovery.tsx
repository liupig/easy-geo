import { approve } from './Flow.tsx'
import { useState, useEffect, useRef } from 'react'
import { kinds, type Draft, type Media, type Kind } from '../../src/shared.ts'
import type { Revision } from '../../src/workspace/contracts.ts'
import { api } from './api.ts'
import { useTask, useData, when } from './ui.tsx'
type Row = { id: string; kind: Kind; updated: number; title: string }
type Snapshot = { content: Draft; revision?: string; media: Media[] }
type Slot = { id: string; timer?: number; last?: Draft; flush?: () => void; chain: Promise<unknown> }
export function useRecovery(
  drafts: Record<Kind, Draft>,
  versions: Partial<Record<Kind, Revision>>,
  dirty: (k: Kind) => boolean,
  loading: boolean,
) {
  const slots = useRef(new Map<Kind, Slot>())
  const [messages, show] = useState<Partial<Record<Kind, string>>>({})
  const recoveries = useData<Row[]>('recoveries', [])
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === 'hidden')
        for (const slot of slots.current.values()) slot.flush?.()
    }
    document.addEventListener('visibilitychange', flush)
    return () => document.removeEventListener('visibilitychange', flush)
  }, [])
  function clear(k: Kind) {
    const s = slots.current.get(k)
    if (!s) return
    slots.current.delete(k)
    clearTimeout(s.timer)
    show((m) => ({ ...m, [k]: undefined }))
    void s.chain
      .then(() => api('recoveries/' + s.id, 'DELETE'))
      .catch(() => show((m) => ({ ...m, [k]: '旧自动保存记录未清理' })))
  }
  useEffect(() => {
    if (loading) return
    for (const k of Object.keys(drafts) as Kind[]) {
      if (!dirty(k)) {
        clear(k)
        continue
      }
      const d = drafts[k],
        revision = versions[k]?.id
      const slot: Slot = slots.current.get(k) ?? { id: crypto.randomUUID(), chain: Promise.resolve() }
      if (slot.last === d) continue
      slots.current.set(k, slot)
      slot.last = d
      const report = (v: string) => {
        if (slots.current.get(k) === slot && slot.last === d) show((m) => ({ ...m, [k]: v }))
      }
      report('正在自动保存…')
      clearTimeout(slot.timer)
      slot.flush = () => {
        clearTimeout(slot.timer)
        slot.flush = undefined
        slot.chain = slot.chain
          .then(async () => {
            const saved = await api<Row>('recoveries/' + slot.id, 'PUT', { content: d, revision })
            report(
              '已自动保存 · ' + new Date(saved.updated).toLocaleTimeString('zh-CN', { hour12: false }),
            )
          })
          .catch((e: Error) => report('自动保存失败 · ' + e.message))
      }
      slot.timer = window.setTimeout(slot.flush, 650)
    }
  }, [drafts, loading, versions])
  return { messages, clear, recoveries }
}

export function Restore({
  rows,
  kind,
  restore,
  reload,
}: {
  rows: Row[]
  kind: Kind
  restore: (s: Snapshot, base?: Revision) => void
  reload: () => Promise<unknown>
}) {
  const t = useTask()
  const saved = rows.filter((i) => i.kind === kind)
  if (!saved.length) return null
  return (
    <details className="ws recovery">
      <summary>
        有 {saved.length} 份自动保存的{kinds[kind]}草稿 <span>查看与恢复</span>
      </summary>
      {t.notice}
      {saved.map((i) => (
        <div className="ws-between" key={i.id}>
          <span>
            可恢复 · {i.title || '未命名'} · {when(i.updated)}
          </span>
          <div className="ws-row">
            <button
              disabled={t.busy}
              onClick={() =>
                t.run(async () => {
                  const s = await api<Snapshot>('recoveries/' + i.id)
                  const base = s.revision ? await api<Revision>('revisions/' + s.revision) : undefined
                  restore(s, base)
                })
              }
            >
              恢复自动保存
            </button>
            <button
              disabled={t.busy}
              onClick={async () => {
                if (await approve('删除这条自动保存记录？'))
                  void t.run(async () => {
                    await api('recoveries/' + i.id + '?updated=' + i.updated, 'DELETE')
                    await reload()
                  })
              }}
            >
              忽略
            </button>
          </div>
        </div>
      ))}
    </details>
  )
}
