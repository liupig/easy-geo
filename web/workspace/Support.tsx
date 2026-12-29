import { useState } from 'react'
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CirclePause,
  Clock3,
  FileCheck2,
  Layers3,
  Search,
  X,
} from 'lucide-react'
import {
  kinds,
  site,
  specFor,
  status,
  type Account,
  type Kind,
  type Platform,
  type catalog,
} from '../../src/shared.ts'
import {
  directAccount,
  formats,
  loginMethod,
  mediaSpec,
  states,
  formatName,
  type Format,
  type Network,
  type Overview,
} from '../../src/direct/catalog.ts'
import type { Coverage, CoverageEntry } from '../../src/workspace/coverage.ts'
import { when } from './ui.tsx'
import './support.css'

const buckets = {
  all: ['支持项目', Layers3],
  received: ['实投已接收', CircleCheck],
  prepared: ['试填通过', FileCheck2],
  attention: ['待处理', CirclePause],
  none: ['未验收', CircleDashed],
} as const
type Bucket = keyof typeof buckets
const routes = { browser: '官网发布', direct: '海外直连', buffer: 'Buffer', articleApi: '文章 API' }
type Route = keyof typeof routes
type Result = { group: Exclude<Bucket, 'all'>; label: string }
export function outcome(entry?: CoverageEntry): Result {
  const { receipt: r, check: c, direct } = entry ?? {}
  if (r?.state === 'accepted' && r.review !== 'denied') {
    const label =
      r.review === 'pending'
        ? '审核中'
        : r.visibility === 'public'
          ? '公开可读'
          : c?.stage === 'published'
            ? '后台已发布'
            : r.review === 'approved'
              ? '审核通过'
              : '已接收'
    return { group: 'received', label }
  }
  if (direct?.state === 'accepted') return { group: 'received', label: '已接收' }
  if (r?.review === 'denied') return { group: 'attention', label: '审核未通过' }
  if (c?.stage === 'prepared' && (!r || r.state === 'failed' || r.state === 'unknown'))
    return { group: 'prepared', label: r?.state === 'unknown' ? '试填通过 · 原投稿待核实' : '试填通过' }
  if (c?.stage === 'trialFailed') return { group: 'attention', label: '试填未通过' }
  if (c?.stage === 'paused' && r && (r.state === 'failed' || r.state === 'unknown'))
    return { group: 'attention', label: '暂缓验收' }
  if (c?.stage === 'declaration' && !r) return { group: 'attention', label: '待原创确认' }
  if (r) return { group: 'attention', label: status[r.state] }
  if (direct) return { group: 'attention', label: states[direct.state] }
  return { group: 'none', label: '未验收' }
}
export function TargetCheck({ entry, buffer }: { entry?: CoverageEntry; buffer: boolean }) {
  if (!entry) return null
  const result = outcome(entry)
  return (
    <small className={'cv-small cv-' + result.group} title={entry.check?.note}>
      <i />
      {buffer ? 'Buffer · ' : ''}
      {result.label}
    </small>
  )
}
type Item = {
  id: Platform
  route: Route
  format: Kind | Format
  title: string
  key: string
  connected: boolean
  entry?: CoverageEntry
  result: Result
  draftOnly: boolean
}
type Props = {
  platforms: typeof catalog
  accounts: Account[]
  extra: Platform[]
  direct: Overview
  data: Coverage | null
  receipt: (id: string) => void
}
function capabilities({ platforms, accounts, extra, direct, data }: Props) {
  const ready = new Set([...extra, ...accounts.filter((a) => a.state === 'connected').map((a) => a.id)])
  const items: Item[] = []
  for (const p of platforms) {
    if (p.provider === 'buffer') {
      const network = p.id as Network
      for (const format of formats[network]) {
        const key = 'direct/' + p.id + '/' + format
        const entry = data?.[key]
        items.push({
          id: p.id,
          route: 'direct',
          format,
          title: formatName(network, format),
          key,
          entry,
          connected: !!directAccount(network, format, direct.connections),
          draftOnly: false,
          result: outcome(entry),
        })
      }
    }
    for (const k of p.kinds) {
      if (p.id === 'youtube' && k !== 'video') continue // Community posts only use the direct connection.
      const key = p.id + '/' + k
      const entry = data?.[key]
      const draftOnly = p.modes[k] === 'draft'
      items.push({
        id: p.id,
        route: p.provider,
        format: k,
        title: kinds[k] + (draftOnly ? ' · 仅存草稿' : ''),
        key,
        entry,
        connected: ready.has(p.id),
        draftOnly,
        result: outcome(entry),
      })
    }
  }
  return items
}
function detail(item: Item, direct: Overview) {
  if (item.route === 'direct') {
    const p = item.id as Network,
      f = item.format as Format
    const account = directAccount(p, f, direct.connections)
    const method = account?.mode ?? loginMethod(p, f, direct.oauth)
    const media = mediaSpec(p, f, method === 'browser')
    const count = media.min === media.max ? media.max : media.min + ' 至 ' + media.max
    const files = media.accept
      .map((k) => ({ photo: '图片', video: '视频', document: 'PDF' })[k])
      .join('或')
    const login =
      method === 'unavailable'
        ? '需要配置官方授权'
        : method !== 'browser'
          ? '官方授权'
          : p === 'substack'
            ? '官网登录 · 自动提交'
            : p === 'x'
              ? 'X 官网直连 · 可填稿或单稿确认发布'
              : '官网辅助填写 · 本人确认发布'
    return [
      login,
      media.max
        ? (media.source === 'url' ? '外链素材' : '本地素材') + ' · ' + count + ' 个' + files
        : '无媒体附件',
    ].join(' · ')
  }
  const spec = specFor(item.id, item.format as Kind)
  const required = spec.fields.filter((f) => f.required).map((f) => f.label)
  return [
    item.draftOnly ? '仅存平台草稿' : '',
    spec.media,
    required.length ? '必填 ' + required.join('、') : '',
    spec.textLimit ? '最多 ' + spec.textLimit + ' 字' : '',
  ]
    .filter(Boolean)
    .join(' · ')
}
const emptyMessage = '暂无验收记录'
function explanation(item: Item) {
  const { receipt: r, direct, check } = item.entry ?? {}
  if (r?.review === 'denied') return '后台审核未通过'
  if (r?.state === 'accepted') {
    if (item.result.label === '后台已发布' && check) return check.note
    if (item.result.label === '审核通过') return '审核通过'
    if (check?.stage === 'checked' && (r.review === 'pending' || r.visibility === 'public'))
      return check.note
    if (r.review === 'pending') return '平台审核中'
    if (r.visibility === 'public') return '已核实公开'
    return '平台已接收'
  }
  if (check) return check.note
  if (r?.state === 'drafted') return '已存平台草稿 · 未发表'
  if (r?.state === 'unknown' || direct?.state === 'unknown')
    return '没有明确的投稿结果，请先核对原作品，避免重复提交。'
  if (direct) return '最近直连投稿 · ' + states[direct.state]
  if (r) return '最近投稿 · ' + status[r.state]
  return emptyMessage
}
const resultIcon = { received: Check, prepared: FileCheck2, attention: CirclePause, none: CircleDashed }
export function Support(props: Props) {
  const [filter, choose] = useState<Bucket>('all')
  const [route, setRoute] = useState('')
  const [format, setFormat] = useState('')
  const [term, search] = useState('')
  const [only, toggle] = useState(false)
  const [expanded, expand] = useState('')
  const items = capabilities(props)
  const q = term.trim().toLowerCase()
  const scoped = items.filter(
    (it) =>
      (!route || it.route === route) &&
      (!format || it.title.split(' · ')[0] === format) &&
      (!only || it.connected) &&
      [
        site(it.id).name,
        it.id,
        it.title,
        routes[it.route],
        site(it.id).region === 'cn' ? '国内' : '海外',
      ].some((v) => v.toLowerCase().includes(q)),
  )
  const visible = scoped.filter((i) => filter === 'all' || i.result.group === filter)
  const rows = props.platforms
    .map((p) => ({ p, list: visible.filter((it) => it.id === p.id) }))
    .filter((r) => r.list.length)
  const n = new Set(scoped.map((it) => it.id)).size
  const reset = () => {
    choose('all')
    setRoute('')
    setFormat('')
    search('')
    toggle(false)
    expand('')
  }
  const counts = (k: Bucket) =>
    k === 'all' ? scoped.length : scoped.filter((it) => it.result.group === k).length
  const received = ['公开可读', '后台已发布', '审核中', '审核通过', '已接收']
    .map((label) => {
      const count = scoped.filter((i) => i.result.label === label).length
      const short = label === '公开可读' ? '公开' : label === '后台已发布' ? '后台发布' : label
      return count ? short + ' ' + count : ''
    })
    .filter(Boolean)
  const desc: Record<Bucket, string> = {
    all: n + ' 个平台',
    received: received.join(' · ') || '暂无接收回执',
    prepared: '仅完成提交前填写',
    attention: '暂缓、声明或异常',
    none: '尚无本机记录',
  }
  if (!props.data) return <div className="card cv-wait">正在读取平台验收记录…</div>
  return (
    <div className="cv">
      <div className="cv-stats" role="group" aria-label="按验收进度筛选">
        {(Object.keys(buckets) as Bucket[]).map((k) => {
          const [title, Icon] = buckets[k]
          return (
            <button
              key={k}
              className={'cv-' + k}
              aria-pressed={filter === k}
              onClick={() => {
                choose(k)
                expand('')
              }}
            >
              <span>
                <Icon size={17} />
                {title}
              </span>
              <strong>{counts(k)}</strong>
              <small>{desc[k]}</small>
            </button>
          )
        })}
      </div>
      <div className="card cv-list">
        <div className="cv-tools">
          <div className="cv-search">
            <Search size={16} />
            <input
              aria-label="搜索平台或内容"
              placeholder="搜索平台或内容类型"
              value={term}
              onChange={(e) => search(e.target.value)}
            />
            {term && (
              <button aria-label="清除关键词" onClick={() => search('')}>
                <X size={15} />
              </button>
            )}
          </div>
          <select value={route} aria-label="筛选发布方式" onChange={(e) => setRoute(e.target.value)}>
            <option value="">全部方式</option>
            {Object.entries(routes).map(([v, l]) => (
              <option key={v} value={v}>
                {v === 'browser' ? '国内官网' : l}
              </option>
            ))}
          </select>
          <select value={format} aria-label="筛选支持内容" onChange={(e) => setFormat(e.target.value)}>
            <option value="">全部类型</option>
            {[...new Set(items.map((i) => i.title.split(' · ')[0]))].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
          <label>
            <input type="checkbox" checked={only} onChange={(e) => toggle(e.target.checked)} />
            仅已连接
          </label>
          <span className="cv-count" aria-live="polite">
            {rows.length} 个平台 · {visible.length} 项
          </span>
          {(filter !== 'all' || route || format || only || term) && (
            <button className="link" onClick={reset}>
              重置
            </button>
          )}
        </div>
        <div className="cv-head cv-grid">
          <span>平台</span>
          <span>发布方式</span>
          <span>支持内容与验收结果</span>
          <span>详情</span>
        </div>
        {rows.map(({ p, list }) => {
          const open = expanded === p.id
          const id = 'cv-detail-' + p.id
          const hasConnection = list.some((i) => i.connected)
          return (
            <section
              className={'cv-row' + (open ? ' cv-expanded' : '')}
              key={p.id}
              aria-label={p.name + ' 支持与验收'}
            >
              <button
                className="cv-line cv-grid"
                aria-controls={id}
                aria-expanded={open}
                onClick={() => expand(open ? '' : p.id)}
              >
                <span className="cv-platform">
                  <span className={'brand ' + p.id}>
                    <img alt="" src={'/icons/' + p.icon} />
                  </span>
                  <span>
                    <b>{p.name}</b>
                    <small className={hasConnection ? 'cv-online' : ''}>
                      {hasConnection ? '已连接' : '未连接'}
                    </small>
                  </span>
                </span>
                <span className="cv-lanes">
                  {[...new Set(list.map((i) => i.route))].map((key) => (
                    <span className="cv-lane" key={key}>
                      <span className="cv-via">
                        {key === 'browser' && list.every((i) => i.draftOnly) ? '官网草稿' : routes[key]}
                      </span>
                      <span className="cv-chips">
                        {list
                          .filter((it) => it.route === key)
                          .map((it) => {
                            const { group, label } = it.result
                            const Icon = label === '审核中' ? Clock3 : resultIcon[group]
                            const prior = group !== 'received' && it.entry?.verified
                            return (
                              <span
                                key={it.key}
                                className={
                                  'cv-tag cv-' + group + (label === '审核中' ? ' cv-pending' : '')
                                }
                              >
                                <b>{it.title}</b>
                                {prior && (
                                  <span className="cv-received" title={prior.note}>
                                    <Check size={13} />
                                    此前已验收
                                  </span>
                                )}
                                <span>
                                  <Icon size={13} />
                                  {prior && it.entry?.receipt?.state === 'failed' && !it.entry.check
                                    ? '最近未提交'
                                    : label}
                                </span>
                              </span>
                            )
                          })}
                      </span>
                    </span>
                  ))}
                </span>
                <ChevronDown size={17} className="cv-chevron" />
              </button>
              <div id={id} hidden={!open} className="cv-detail">
                {open && (
                  <a className="link" href={'#requirements/' + p.id}>
                    查看{p.name}投稿参数 <ArrowUpRight size={14} />
                  </a>
                )}
                {open &&
                  list.map((it) => {
                    const { receipt: r, check: c, direct, verified } = it.entry ?? {}
                    const time = c?.at ?? r?.updated ?? direct?.updated
                    return (
                      <div key={it.key} className="cv-proof">
                        <div>
                          <b>
                            {it.draftOnly ? '官网草稿' : routes[it.route]} · {it.title}
                          </b>
                          <small>
                            {it.connected ? '已连接' : '未连接'}
                            {time ? ' · ' + when(time) : ''}
                          </small>
                        </div>
                        <div>
                          <div>{explanation(it)}</div>
                          <small>{detail(it, props.direct)}</small>
                          {r && (
                            <small>
                              最近任务 · {status[r.state]} · {when(r.updated)}
                            </small>
                          )}
                          {verified && (
                            <small>
                              此前验收 · {when(verified.at)} · {verified.note}{' '}
                              <button className="link" onClick={() => props.receipt(verified.id)}>
                                查看验收回执
                              </button>
                            </small>
                          )}
                        </div>
                        {r?.id && (
                          <button className="link" onClick={() => props.receipt(r.id!)}>
                            查看回执
                            <ArrowUpRight size={15} />
                          </button>
                        )}
                      </div>
                    )
                  })}
              </div>
            </section>
          )
        })}
        {!rows.length && (
          <div className="cv-empty">
            <CircleDot size={24} />
            <b>没有符合条件的项目</b>
            <button className="link" onClick={reset}>
              清除筛选
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
