import { useMemo, useState } from 'react'
import { Check, CircleCheck, Circle, ShieldCheck } from 'lucide-react'
import {
  site,
  issues,
  modeFor,
  type Media,
  type Draft,
  type Account,
  type Platform,
} from '../../src/shared.ts'
import { api } from './api.ts'
import { Panel, Photo, useTask } from './ui.tsx'
import { Preview } from './Media.tsx'
type CheckResult = {
  errors: string[]
  duplicates: { platform: Platform; state: string; job: string }[]
  captions: Partial<Record<Platform, string>>
}
export function Guide({
  d,
  accounts,
  media,
  plan,
}: {
  d: Draft
  accounts: Account[]
  media: Media[]
  plan: () => void
}) {
  const [response, set] = useState<{ draft: Draft; result: CheckResult }>(),
    t = useTask()
  const result = response?.draft === d ? response.result : undefined
  const hasContent = d.kind === 'photo' || d.kind === 'video' ? !!d.media.length : !!d.body.trim()
  const remaining = useMemo(() => issues(d, accounts, media), [d, accounts, media])
  const [verified, mark] = useState<Draft>()
  const active = !hasContent ? 0 : !d.platforms.length ? 1 : remaining.length || verified !== d ? 2 : 3
  const jump = (id: string) =>
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const review = () =>
    t.run(async () => {
      const result = await api<CheckResult>('check', 'POST', d)
      set({ draft: d, result })
      mark(result.errors.length ? undefined : d)
    })
  return (
    <>
      <section className="card check-panel">
        <div className="section-title">
          <h2>发布前核对</h2>
          <span className={remaining.length ? 'badge pending' : 'badge'}>
            {remaining.length ? remaining.length + ' 项待检查' : verified === d ? '已校验' : '可核对'}
          </span>
        </div>
        {remaining.length ? (
          <ul className="check-list">
            {remaining.slice(0, 3).map((e, i) => (
              <li key={i}>
                <Circle className="incomplete" size={17} />
                {e}
              </li>
            ))}
          </ul>
        ) : (
          <ul className="check-list">
            <li>
              <CircleCheck size={17} />
              稿件与素材符合所选平台要求
            </li>
            <li>
              <CircleCheck size={17} />
              已连接 {d.platforms.length} 个目标平台
            </li>
          </ul>
        )}
        <div role="navigation" className="publish-guide" aria-label="发布步骤">
          {['编辑内容', '选择平台', '发布前核对', '发布与排期'].map((label, n) => (
            <button
              key={label}
              aria-label={label}
              aria-current={active === n ? 'step' : undefined}
              className={n < active ? 'complete' : ''}
              disabled={t.busy}
              onClick={() => {
                if (n < 2) jump(n ? 'publish-targets' : 'compose-content')
                else if (n === 2 || active < 3) void review()
                else jump('send-actions')
              }}
            >
              <i>{n < active ? <Check size={12} /> : n + 1}</i>
              {n === 2 && <ShieldCheck size={17} />}
              {n === 2 ? '核对各平台定稿' : label}
            </button>
          ))}
        </div>
      </section>
      {t.notice}
      {result && (
        <Panel title="发布前核对" close={() => set(undefined)}>
          {result.errors.length ? (
            <div className="ws-alert">
              {result.errors.map((e, i) => (
                <p key={i}>{e}</p>
              ))}
            </div>
          ) : (
            <b>已通过本机校验 · {d.platforms.length} 个目标</b>
          )}
          {result.duplicates.map((i) => (
            <div key={i.platform} className="ws-alert">
              {site(i.platform).name} 有相同记录 · {i.job}，请先检查回执。
            </div>
          ))}
          {d.platforms.map((p) => (
            <section className="ws-box ws-stack" key={p}>
              <h3>
                {site(p).name} · {modeFor(p, d.kind) === 'draft' ? '仅存平台草稿' : '提交投稿'}
              </h3>
              <small>
                {accounts.find((a) => a.id === p)?.state === 'connected'
                  ? '默认账号已连接'
                  : '默认账号未连接'}
              </small>
              <div className="ws-row">
                {d.media.map((id) =>
                  media.find((m) => m.id === id)?.kind === 'photo' ? (
                    <Photo key={id} id={id} />
                  ) : (
                    <small key={id}>{media.find((m) => m.id === id)?.name}</small>
                  ),
                )}
              </div>
              <Preview d={d} platform={p} />
              {result.captions[p] && (
                <details>
                  <summary>实际发送文案</summary>
                  <pre>{result.captions[p]}</pre>
                </details>
              )}
            </section>
          ))}
          <div className="ws-row">
            <button onClick={() => set(undefined)}>返回编辑</button>
            {!!d.platforms.length && (
              <button
                onClick={() => {
                  set(undefined)
                  plan()
                }}
              >
                多账号与排期
              </button>
            )}
            {!result.errors.length && (
              <button
                className="ws-cta"
                onClick={() => {
                  set(undefined)
                  jump('send-actions')
                }}
              >
                前往发布
              </button>
            )}
          </div>
        </Panel>
      )}
    </>
  )
}
