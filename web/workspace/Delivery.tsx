import {approve} from './Flow.tsx'
import { useState } from 'react'
import { site } from '../../src/shared.ts'
import type { Evidence, ReceiptEvent } from '../../src/workspace/contracts.ts'
import { api } from './api.ts'
import { Panel, useData, useTask, state, when, wall } from './ui.tsx'
type Detail = Evidence & { manageUrl: string; events: ReceiptEvent[] }
export function Delivery({
  id,
  close,
  refresh,
}: {
  id: string
  close: () => void
  refresh: () => Promise<unknown>
}) {
  const path = 'deliveries/' + id,
    info = useData<Detail | null>(path, null),
    m = info.data
  const { run, busy, notice } = useTask()
  const [reason, note] = useState(''),
    [result, decide] = useState('record')
  const change = (action: string, body?: unknown) =>
    run(async () => {
      info.set(await api<Detail>(path + '/' + action, 'POST', body))
      decide('record')
      note('')
      await refresh()
    })
  return (
    <Panel title="作品与核实记录" close={close}>
      {info.error}
      {notice}
      {m && (
        <>
          <div className="ws-row">
            <b>
              {site(m.platform).name} · {m.label}
            </b>
            <span className="ws-pill">{state(m.state)}</span>
            <a href={m.manageUrl} target="_blank" rel="noreferrer">
              打开平台后台 ↗
            </a>
          </div>
          <p>
            编号 {m.workId || '未取得'} ·{' '}
            {m.visibility === 'unknown' ? '可见性未知' : state(m.visibility)} ·{' '}
            {m.review === 'unknown' ? '审核未知' : state(m.review)} · 实际发布 {when(m.published)}
          </p>
          {m.url && (
            <a href={m.url} target="_blank" rel="noreferrer">
              {m.url} ↗
            </a>
          )}
          <small>
            投递 {id} · 版本 {m.revision || '临时定稿'}
          </small>
          <details>
            <summary>查看投递快照</summary>
            <pre>{JSON.stringify(m.payload, null, 2)}</pre>
          </details>
          {['accepted', 'unknown', 'forwarded', 'drafted', 'rejected'].includes(m.state) && (
            <button disabled={busy} className="ws-cta" onClick={() => change('reconcile')}>
              查询回执与作品链接
            </button>
          )}
          {['accepted', 'unknown', 'drafted', 'rejected'].includes(m.state) && (
            <details open={m.state === 'unknown'}>
              <summary>人工核实与补录</summary>
              <form
                className="ws-stack"
                key={m.version}
                onSubmit={async (e) => {
                  e.preventDefault()
                  const f = new FormData(e.currentTarget),
                    get = (k: string) => String(f.get(k) || '').trim() || undefined
                  if (
                    result === 'notSubmitted' &&
                    !await approve('已在原账号后台确认没有提交？确认后才可重试。')
                  )
                    return
                  void change('resolve', {
                    version: m.version,
                    result,
                    reason,
                    url: get('url'),
                    workId: get('workId'),
                    published:
                      get('published') && (!m.published || get('published') !== wall(m.published))
                        ? new Date(get('published')!).getTime()
                        : undefined,
                    visibility: get('visibility'),
                    review: get('review'),
                  })
                }}
              >
                {m.state === 'unknown' && (
                  <select value={result} onChange={(e) => decide(e.target.value)}>
                    <option value="record">只补充证据</option>
                    {m.mode === 'draft' ? (
                      <option value="drafted">已在草稿箱</option>
                    ) : (
                      <option value="accepted">平台已接收</option>
                    )}
                    <option value="notSubmitted">已确认未提交</option>
                  </select>
                )}
                <div className="ws-grid">
                  <label>
                    作品编号
                    <input name="workId" defaultValue={m.workId ?? ''} />
                  </label>
                  <label>
                    实际发布时间
                    <input
                      type="datetime-local"
                      name="published"
                      defaultValue={m.published ? wall(m.published) : ''}
                    />
                  </label>
                </div>
                <label>
                  公开作品地址
                  <input type="url" name="url" defaultValue={m.url ?? ''} placeholder="https://…" />
                </label>
                <div className="ws-grid">
                  {[
                    ['visibility', '可见性', m.visibility, 'public', 'private', 'restricted'],
                    ['review', '审核', m.review, 'pending', 'approved', 'denied'],
                  ].map(([field, title, value, ...opts]) => (
                    <label key={field}>
                      {title}
                      <select name={field} defaultValue={value}>
                        <option value="unknown">未知</option>
                        {opts.map((o) => (
                          <option key={o} value={o}>
                            {state(o)}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
                <input
                  required
                  minLength={2}
                  placeholder="核实依据"
                  value={reason}
                  onChange={(e) => note(e.target.value)}
                />
                <button disabled={busy}>保存核实结果</button>
              </form>
            </details>
          )}
          <h3>处理经过</h3>
          {m.events.map((e) => (
            <div className="ws-line" key={e.id}>
              <small>
                {when(e.at)} · 第 {e.attempt} 次 · {e.source}
              </small>
              <div>
                {state(e.state)} · {e.detail}
              </div>
            </div>
          ))}
        </>
      )}
    </Panel>
  )
}
