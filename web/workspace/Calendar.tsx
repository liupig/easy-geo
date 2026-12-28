import { approve } from './Flow.tsx'
import { useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { site, type Draft, type Platform, type Job } from '../../src/shared.ts'
import type { Profile, Revision, Schedule, DocumentRow } from '../../src/workspace/contracts.ts'
import { Panel, state, useData, useTask, wall, when } from './ui.tsx'
import { api } from './api.ts'
import { emptyAccounts } from './Accounts.tsx'
import { Preview } from './Media.tsx'

type Target = {
  profile: string
  platform: Platform
  executor: 'now' | 'local' | 'buffer'
  zone: string
  localTime: string
  revision?: string
  content?: Draft
}
type Confirmation = {
  confirmation: string
  items: {
    platform: Platform
    profile: string
    mode: string
    payload: Draft
    executor: string
    due: number
    conflicts: { id: string; due: number }[]
    duplicate: string | null
    label: string
  }[]
}
const executors: Record<string, string> = { now: '立即入队', buffer: 'Buffer 预约', local: '本机定时' }
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
export function Batch({
  immediate = false,
  d,
  revision,
  close,
  done,
}: {
  immediate?: boolean
  d: Draft
  revision?: string
  close: () => void
  done: () => void
}) {
  const accounts = useData('accounts', emptyAccounts),
    docs = useData<DocumentRow[]>('documents', []),
    t = useTask()
  const [targets, choose] = useState<Target[]>([]),
    [review, preview] = useState<Confirmation>(),
    [key, identify] = useState(''),
    [repeat, allow] = useState(false)
  const [frequency, setFrequency] = useState(''),
    [count, setCount] = useState(3),
    [allowConflicts, ack] = useState(false)
  const recurrence = frequency ? { frequency, count } : undefined
  const conflict = review?.items.some((i) => i.conflicts.length)
  const profiles = accounts.data.profiles.filter(
    (a) => d.platforms.includes(a.platform) && a.state === 'connected',
  )
  const target = (a: Profile): Target => ({
    profile: a.id,
    platform: a.platform,
    zone,
    localTime: wall(Date.now() + 3600000),
    executor: immediate ? 'now' : 'local',
    revision,
  })
  const update = (v: Target, patch: Partial<Target>) =>
    choose((all) => all.map((a) => (a.profile === v.profile ? { ...a, ...patch } : a)))
  const trial =
    d.platforms.length === 1 &&
    ((d.kind === 'video' && ['douyin', 'bilibili'].includes(d.platforms[0])) ||
      (d.kind === 'article' && d.platforms[0] === 'wechat'))
  const duplicate = review?.items.some((v) => v.duplicate)
  return (
    <Panel title="多账号与排期" close={close}>
      {t.notice}
      {accounts.error}
      {docs.error}
      {!review ? (
        <>
          <div className="account-intro">
            <h3>
              {immediate ? '立即发布' : '设置发布计划'} · 已选 {targets.length} / {profiles.length}{' '}
              个账号
            </h3>
            <small>
              按账号勾选目标，每个账号独立生成任务和回执。
              {immediate
                ? '下一步会先预览，确认后入队。'
                : '本机定时需保持服务运行，超时 5 分钟将暂停。Buffer 预约会立即上传定稿和素材。'}
            </small>
          </div>
          <div className="ws-row">
            <button onClick={() => choose(profiles.map(target))}>全选账号</button>
            {accounts.data.groups.map((g) => (
              <button
                key={g.id}
                onClick={() => choose(profiles.filter((a) => g.members.includes(a.id)).map(target))}
              >
                {g.name}
              </button>
            ))}
          </div>
          {!profiles.length && <p>请先选择平台并连接账号。</p>}
          {profiles.map((a) => {
            const v = targets.find((i) => i.profile === a.id)
            return (
              <div key={a.id} className="ws-box ws-stack">
                <label className="ws-check">
                  <input
                    type="checkbox"
                    checked={!!v}
                    onChange={(e) =>
                      choose(e.target.checked ? [...targets, target(a)] : targets.filter((i) => i !== v))
                    }
                  />
                  <b>
                    <img className="profile-icon" src={'/icons/' + site(a.platform).icon} alt="" />
                    {site(a.platform).name} · {a.label}
                  </b>
                  {a.primary ? '（默认）' : ''}
                </label>
                {v && (
                  <>
                    <div className="ws-grid">
                      <label>
                        执行方式
                        <select
                          value={v.executor}
                          onChange={(e) => update(v, { executor: e.target.value as Target['executor'] })}
                        >
                          <option value="local">本机定时</option>
                          <option value="now">立即入队</option>
                          {site(a.platform).provider === 'buffer' && (
                            <option value="buffer">Buffer 预约</option>
                          )}
                        </select>
                      </label>
                      <label>
                        定稿
                        <select
                          disabled={t.busy}
                          value={v.content ? v.revision : ''}
                          onChange={(e) => {
                            const id = e.target.value
                            if (!id) return update(v, { revision, content: undefined })
                            void t.run(async () => {
                              const r = await api<Revision>('revisions/' + id)
                              if (!r.content.platforms.includes(a.platform))
                                throw Error('该稿件未选此平台')
                              update(v, { revision: r.id, content: r.content })
                            })
                          }}
                        >
                          <option value="">当前编辑内容</option>
                          {docs.data
                            .filter((r) => !r.archived && r.kind === d.kind)
                            .map((r) => (
                              <option value={r.head} key={r.id}>
                                {r.title} · v{r.count}
                              </option>
                            ))}
                        </select>
                      </label>
                    </div>
                    {v.executor !== 'now' && (
                      <div className="ws-grid">
                        <label>
                          执行时间
                          <input
                            type="datetime-local"
                            value={v.localTime}
                            onChange={(e) => update(v, { localTime: e.target.value })}
                          />
                        </label>
                        <label>
                          IANA 时区
                          <input value={v.zone} onChange={(e) => update(v, { zone: e.target.value })} />
                        </label>
                      </div>
                    )}
                  </>
                )}
              </div>
            )
          })}
          <div className="ws-grid">
            <label>
              重复规则
              <select value={frequency} onChange={(e) => setFrequency(e.target.value)}>
                <option value="">仅一次</option>
                <option value="daily">每天</option>
                <option value="weekdays">周一至周五</option>
                <option value="weekly">每周</option>
              </select>
            </label>
            {frequency && (
              <label>
                执行总次数（含首次）
                <input
                  type="number"
                  min="2"
                  max="30"
                  value={count}
                  onChange={(e) => setCount(Number(e.target.value))}
                />
              </label>
            )}
          </div>
          {frequency && <small>按账号当地时间重复提交 · 共 {count * targets.length} 次</small>}
          <div className="ws-row">
            <button
              className="ws-cta"
              disabled={!targets.length || t.busy}
              onClick={() =>
                t.run(async () => {
                  preview(
                    await api<Confirmation>('dispatches/preview', 'POST', {
                      content: d,
                      targets,
                      recurrence,
                    }),
                  )
                  identify(crypto.randomUUID())
                  allow(false)
                  ack(false)
                })
              }
            >
              预览 {targets.length} 个目标
            </button>
            {trial && (
              <button
                disabled={t.busy}
                onClick={async () => {
                  if (
                    await approve(
                      '试填将使用默认账号打开真实编辑器并上传素材，平台可能自动保存草稿。不会点击最终提交。继续吗？',
                    )
                  )
                    void t.run(async () => {
                      await api('trial', 'POST', { content: d, confirmUpload: true })
                      close()
                    })
                }}
              >
                默认账号试填
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <b>
            共 {review.items.length} 次执行{frequency ? ' · 请逐项核对重复投稿时间' : ''}
          </b>
          {review.items.map((i, index) => (
            <div className="ws-box ws-stack" key={i.profile + i.due}>
              <b>
                {site(i.platform).name} · {i.label} · {i.mode === 'draft' ? '存平台草稿' : '投稿'}
              </b>
              <p>
                {executors[i.executor]}{' '}
                {i.due
                  ? new Date(i.due).toLocaleString('zh-CN', {
                      timeZone: targets.find((v) => v.profile === i.profile)?.zone,
                      timeZoneName: 'short',
                    })
                  : ''}
              </p>
              {i.duplicate && <div className="ws-alert">相同记录 {i.duplicate}</div>}
              {i.conflicts.length > 0 && (
                <div className="ws-alert">
                  该账号 5 分钟内另有计划 · {i.conflicts.map((c) => when(c.due)).join('、')}
                </div>
              )}
              {(!index || review.items[index - 1].profile !== i.profile) && (
                <Preview d={i.payload} platform={i.platform} />
              )}
              <details>
                <summary>展开完整字段和素材编号</summary>
                <pre>{JSON.stringify(i.payload, null, 2)}</pre>
              </details>
            </div>
          ))}
          {conflict && (
            <label className="ws-check">
              <input type="checkbox" checked={allowConflicts} onChange={(e) => ack(e.target.checked)} />
              已核实时间冲突，保留这些计划
            </label>
          )}
          {duplicate && (
            <label className="ws-check">
              <input type="checkbox" checked={repeat} onChange={(e) => allow(e.target.checked)} />
              已核实相同记录，确实需要重发
            </label>
          )}
          <div className="ws-row">
            <button disabled={t.busy} onClick={() => preview(undefined)}>
              返回调整
            </button>
            <button
              className="ws-cta"
              disabled={t.busy || (!!duplicate && !repeat) || (!!conflict && !allowConflicts)}
              onClick={() =>
                t.run(async () => {
                  await api(
                    'dispatches',
                    'POST',
                    {
                      content: d,
                      targets,
                      repeat,
                      recurrence,
                      allowConflicts,
                      confirmation: review.confirmation,
                    },
                    key,
                  )
                  done()
                })
              }
            >
              确认执行与预约
            </button>
          </div>
        </>
      )}
    </Panel>
  )
}
function Move({
  s,
  close,
  reload,
  date,
}: {
  s: Schedule
  close: () => void
  reload: () => Promise<void>
  date?: string
}) {
  const [time, set] = useState(
      (date || wall(s.due, s.zone).slice(0, 10)) + wall(s.due, s.zone).slice(10),
    ),
    t = useTask()
  return (
    <Panel title="确认改期" close={close}>
      {t.notice}
      <b>{s.title}</b>
      <p>
        {s.label} · {executors[s.executor]} · {s.zone}
      </p>
      <input type="datetime-local" value={time} onChange={(e) => set(e.target.value)} />
      <button
        className="ws-cta"
        disabled={t.busy}
        onClick={() =>
          t.run(async () => {
            await api('schedules/' + s.id, 'PATCH', {
              localTime: time,
              zone: s.zone,
              version: s.version,
            })
            await reload()
            close()
          })
        }
      >
        确认新时间
      </button>
    </Panel>
  )
}
const canMove = (s: Schedule) => ['planned', 'paused', 'reserved', 'mismatch'].includes(s.state)

function conflictsWithinView(list: Schedule[]) {
  const previous = new Map<string, Schedule>()
  const conflicts = new Set<string>()
  const time = (s: Schedule) => s.remoteDue ?? s.due
  for (const item of list
    .filter((s) =>
      [
        'planned',
        'claimed',
        'changing',
        'uncertain',
        'reserved',
        'mismatch',
        'queued',
        'preparing',
        'submitting',
        'verifying',
        'forwarded',
        'unknown',
      ].includes(s.state),
    )
    .sort((a, b) => time(a) - time(b))) {
    const last = previous.get(item.profile)
    if (last && time(item) - time(last) < 300000) {
      conflicts.add(item.id)
      conflicts.add(last.id)
    }
    previous.set(item.profile, item)
  }
  return conflicts
}
export function Calendar({
  receipt,
  initialList,
}: {
  receipt: (id: string) => void
  initialList: boolean
}) {
  const t = useTask()
  const [checked, select] = useState<Record<string, number>>({}),
    [daysShift, shiftBy] = useState(1)
  const [visible, setVisible] = useState(50)
  const [move, edit] = useState<{ s: Schedule; date?: string }>(),
    [view, tab] = useState(initialList ? '列表' : '周'),
    [date, show] = useState(new Date()),
    [filter, search] = useState('')
  const start = new Date(date)
  start.setHours(0, 0, 0, 0)
  if (view === '月') start.setDate(1)
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
  const days = Array.from({ length: view === '月' ? 42 : 7 }, (_, n) => {
    const v = new Date(start)
    v.setDate(start.getDate() + n)
    return wall(v.getTime()).slice(0, 10)
  })
  const end = new Date(start)
  end.setDate(end.getDate() + days.length)
  const query =
    view === '列表' ? 'schedules' : 'schedules?from=' + start.getTime() + '&to=' + end.getTime()
  const list = useData<Schedule[]>(query, [], 12000)
  function shift(n: number) {
    const d = new Date(date)
    if (view === '月') {
      d.setDate(1)
      d.setMonth(d.getMonth() + n)
    } else d.setDate(d.getDate() + 7 * n)
    show(d)
  }
  const items = list.data.filter((s) =>
    [site(s.platform).name, s.label, s.title, state(s.state)]
      .join(' ')
      .toLowerCase()
      .includes(filter.toLowerCase()),
  )
  if (view === '列表') {
    const active = (s: Schedule) =>
      [
        'planned',
        'paused',
        'reserved',
        'changing',
        'mismatch',
        'uncertain',
        'queued',
        'preparing',
        'verifying',
        'submitting',
        'forwarded',
        'unknown',
      ].includes(s.state)
    items.sort(
      (a, b) => Number(active(b)) - Number(active(a)) || (active(a) ? a.due - b.due : b.due - a.due),
    )
  }
  const conflicts = conflictsWithinView(list.data)
  const flagged = items.filter((s) => conflicts.has(s.id))
  const byDay = new Map<string, Schedule[]>()
  if (view !== '列表')
    for (const s of items) {
      const day = wall(s.due).slice(0, 10)
      const entries = byDay.get(day) ?? []
      entries.push(s)
      byDay.set(day, entries)
    }
  const eligible = items.filter(
    (s) => s.executor === 'local' && !s.job && ['planned', 'paused'].includes(s.state),
  )
  const eligibleIds = new Set(eligible.map((s) => s.id))
  const picked = eligible
    .filter((s) => checked[s.id] !== undefined)
    .map((s) => ({ id: s.id, version: checked[s.id] }))
  function bulk(action: 'move' | 'cancel') {
    void t.run(async () => {
      const body = { items: picked, action, days: daysShift }
      const r = await api<{
        confirmation: string
        changes: { label: string; from: number; due: number }[]
      }>('schedules/bulk', 'POST', body)
      if (
        !(await approve(
          '确定' +
            (action === 'move' ? '改期并启用' : '取消') +
            r.changes.length +
            ' 条本机计划？\n' +
            r.changes
              .map(
                (i) => i.label + ' · ' + when(i.from) + (action === 'move' ? ' → ' + when(i.due) : ''),
              )
              .join('\n'),
        ))
      )
        return
      await api('schedules/bulk', 'POST', { ...body, confirmation: r.confirmation })
      select({})
      await list.reload()
    })
  }
  function detail(s: Schedule) {
    if (s.job)
      void t.run(async () => {
        const job = await api<Job>('jobs/' + s.job)
        receipt(job.deliveries[0].id!)
      })
    else if (canMove(s)) edit({ s })
  }
  return (
    <div className="ws ws-stack">
      {list.error}
      {t.notice}
      <div className="calendar-tools ws-between">
        <div className="ws-row">
          {['周', '月', '列表'].map((v) => (
            <button key={v} className={view === v ? 'ws-selected' : ''} onClick={() => tab(v)}>
              {v}
            </button>
          ))}
        </div>
        {view !== '列表' && (
          <div className="ws-row">
            <button aria-label="上一页" onClick={() => shift(-1)}>
              <ChevronLeft size={14} />
            </button>
            <b>
              {view === '周'
                ? days[0] + ' — ' + days[6]
                : date.getFullYear() + ' 年 ' + (date.getMonth() + 1) + ' 月'}
            </b>
            <button aria-label="下一页" onClick={() => shift(1)}>
              <ChevronRight size={14} />
            </button>
            <button onClick={() => show(new Date())}>今天</button>
          </div>
        )}
        <input
          placeholder="搜索稿件、账号或状态"
          value={filter}
          onChange={(e) => {
            search(e.target.value)
            setVisible(50)
          }}
        />
      </div>
      <small>
        {zone} · {items.length} 个目标
      </small>
      {!!flagged.length && (
        <div className="ws-between ws-alert">
          <div>
            <strong>有 {flagged.length} 项排期时间相近</strong>
            <p>同一账号前后两次投稿相隔不足 5 分钟，请核对时间。</p>
          </div>
          {flagged.some(canMove) && (
            <button onClick={() => edit({ s: flagged.find(canMove)! })}>调整时间</button>
          )}
        </div>
      )}
      {view !== '列表' ? (
        <div className={'ws-week ' + (view === '周' ? 'weekly' : 'monthly')}>
          {days.map((day) => (
            <div
              className={'ws-day ' + (day === wall().slice(0, 10) ? 'ws-today' : '')}
              key={day}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                const id = e.dataTransfer.getData('text/plain'),
                  s = items.find((x) => x.id === id)
                if (s && canMove(s)) edit({ s, date: day })
              }}
            >
              <div className="day-title">
                {day.slice(5).replace('-', '月')}日 · 周
                {'日一二三四五六'[new Date(day + 'T12:00').getDay()]}
              </div>
              {view === '周' && !byDay.has(day) && <div className="free-day">暂无排期</div>}
              {byDay.get(day)?.map((s) => (
                <button
                  key={s.id}
                  className={conflicts.has(s.id) ? 'clash' : ''}
                  draggable={canMove(s)}
                  onDragStart={(e) => e.dataTransfer.setData('text/plain', s.id)}
                  onClick={() => detail(s)}
                >
                  <span>
                    {wall(s.due).slice(11)} · {conflicts.has(s.id) ? '冲突' : state(s.state)}
                  </span>
                  <strong>{s.title}</strong>
                  <small>
                    {site(s.platform).name} · {s.label}
                  </small>
                </button>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <>
          {!!eligible.length && (
            <div className="ws-box ws-row">
              <button
                onClick={() =>
                  select(
                    picked.length
                      ? {}
                      : Object.fromEntries(eligible.slice(0, 100).map((s) => [s.id, s.version])),
                  )
                }
              >
                {picked.length ? '清空选择' : '选择本机计划（最多 100 条）'}
              </button>
              {!!picked.length && (
                <>
                  <label>
                    平移天数（可为负）
                    <input
                      type="number"
                      min="-365"
                      max="365"
                      value={daysShift}
                      onChange={(e) => shiftBy(Number(e.target.value))}
                    />
                  </label>
                  <button disabled={t.busy} onClick={() => bulk('move')}>
                    批量改期 · {picked.length}
                  </button>
                  <button disabled={t.busy} onClick={() => bulk('cancel')}>
                    批量取消
                  </button>
                </>
              )}
            </div>
          )}
          {!items.length && (
            <div className="ws-box ws-empty">
              <CalendarDays size={32} />
              <h2>暂无匹配计划</h2>
            </div>
          )}
          {items.slice(0, visible).map((s) => (
            <div className="ws-box ws-stack" key={s.id}>
              <div className="ws-between">
                {eligibleIds.has(s.id) && (
                  <input
                    type="checkbox"
                    aria-label={'选择计划 ' + s.title}
                    checked={checked[s.id] !== undefined}
                    onChange={(e) => {
                      const next = { ...checked }
                      if (e.target.checked) next[s.id] = s.version
                      else delete next[s.id]
                      select(next)
                    }}
                  />
                )}
                <h3>{s.title}</h3>
                <span className="ws-pill">{state(s.state)}</span>
              </div>
              <b>
                {when(s.due)} · {site(s.platform).name} · {s.label} · {executors[s.executor]}
              </b>
              <small>
                {s.zone} {s.remoteDue ? '· 远端 ' + when(s.remoteDue) : ''} {s.message}
              </small>
              <div className="ws-row">
                {s.job && <button onClick={() => detail(s)}>核实回执</button>}
                {canMove(s) && (
                  <>
                    <button onClick={() => edit({ s })}>改期</button>
                    <button
                      disabled={t.busy}
                      onClick={async () => {
                        if (await approve('取消此账号的计划？'))
                          void t.run(async () => {
                            try {
                              await api('schedules/' + s.id + '/cancel', 'POST', { version: s.version })
                            } finally {
                              await list.reload()
                            }
                          })
                      }}
                    >
                      取消计划
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </>
      )}
      {view === '列表' && items.length > visible && (
        <button onClick={() => setVisible((n) => n + 50)}>
          加载更多计划（已显示 {visible} / {items.length}）
        </button>
      )}
      {move && <Move {...move} close={() => edit(undefined)} reload={list.reload} />}
    </div>
  )
}
