import { useState } from 'react'
import { ExternalLink, Search, ChevronRight, BookOpen, CheckCircle2, FileSearch } from 'lucide-react'
import { catalog, site, kinds, type Platform, type Kind, specFor } from '../../src/shared.ts'
import {
  formats,
  formatName,
  webSupported,
  useBrowser,
  type Network,
  type Format,
  type Overview,
} from '../../src/direct/catalog.ts'
import { regularRequirements, directRequirements } from '../../src/publish-requirements.ts'
import type * as Source from '../../src/publish-evidence.ts'
import { useData } from './ui.tsx'
import './requirements.css'

const levels = { editor: '看过编辑页', reference: '已查官方资料', entry: '待登录核对' }
type Channel = 'browser' | 'api' | 'main'
export function Requirements({ direct, initial }: { direct: Overview; initial: Platform }) {
  const [query, search] = useState('')
  const [region, setRegion] = useState('')
  const [channel, setChannel] = useState<Channel>()
  const [format, setFormat] = useState('')
  const sources = useData<typeof Source | null>('publishing/sources', null)
  if (!sources.data) return sources.error ?? <p role="status">正在读取投稿参数…</p>
  const { evidence, inspected } = sources.data
  const list = catalog.filter(
    (p) =>
      !!evidence[p.id] &&
      (!region || p.region === region) &&
      [
        p.name,
        p.id,
        evidence[p.id].note,
        ...p.kinds.map((k) => kinds[k]),
        ...(p.provider === 'buffer'
          ? formats[p.id as Network].map((f) => formatName(p.id as Network, f))
          : []),
      ].some((x) => x.toLowerCase().includes(query.toLowerCase().trim())),
  )
  const p = list.find((p) => p.id === initial) ?? list[0]
  function select(id: Platform) {
    setChannel(undefined)
    setFormat('')
    location.hash = 'requirements/' + id
  }
  function detail(id: Platform) {
    const meta = site(id),
      global = meta.provider === 'buffer',
      n = id as Network
    const ways: Channel[] = !global
      ? ['main']
      : [
          ...(webSupported(n) ? ['browser' as const] : []),
          ...(n === 'substack' ? [] : ['api' as const]),
          'main',
        ]
    const route = channel && ways.includes(channel) ? channel : ways[0]
    const content =
      route === 'main'
        ? meta.kinds
            .filter((k) => id !== 'youtube' || k === 'video')
            .map((k) => ({ key: k, name: kinds[k] }))
        : formats[n]
            .filter((f) => route === 'browser' || !useBrowser(n, f))
            .map((f) => ({ key: f, name: formatName(n, f) }))
    const selected = content.find((c) => c.key === format) ?? content[0]
    const f = selected.key
    const main = route === 'main'
    const native = route === 'browser'
    const accounts = direct.connections.filter(
      (c) => c.mode === route && c.network === id && !c.needsLogin,
    )
    const { required, optional, media, review, limits } = main
      ? regularRequirements(id, f as Kind)
      : directRequirements(
          n,
          f as Format,
          native,
          accounts.length === 1 ? accounts[0].identity : undefined,
        )
    const data = evidence[id]
    const labels = {
      main: global ? 'Buffer' : meta.provider === 'articleApi' ? '文章 API' : '国内官网',
      api: '官方 API',
      browser: '网页直连',
    }
    const mode = main
      ? meta.modes[f as Kind] === 'draft'
        ? '后台保存到平台草稿箱'
        : global
          ? '经 Buffer 提交'
          : meta.provider === 'articleApi'
            ? '官方 API 提交'
            : '后台提交'
      : native
        ? id === 'substack'
          ? '后台提交'
          : id === 'x'
            ? '后台直接提交或页内核对'
            : '后台填稿，页内确认'
        : '后台提交'
    return (
      <article className="requirements-body" aria-label={meta.name + ' 投稿参数'}>
        <div className="req-title">
          <img src={'/icons/' + meta.icon} alt="" />
          <div>
            <h2>{meta.name}</h2>
            <small>{mode}</small>
          </div>
          <a href={data.source} target="_blank" rel="noreferrer">
            {data.level === 'reference' ? '官方文档' : '创作入口'} <ExternalLink size={14} />
          </a>
        </div>
        {global && (
          <div className="req-tabs" aria-label="上传方式">
            {ways.map((k) => (
              <button
                key={k}
                aria-pressed={route === k}
                onClick={() => {
                  setChannel(k)
                  setFormat('')
                }}
              >
                {labels[k]}
              </button>
            ))}
          </div>
        )}
        <div className="req-types" aria-label="投稿类型">
          {content.map((c) => (
            <button key={c.key} aria-pressed={f === c.key} onClick={() => setFormat(c.key)}>
              {c.name}
            </button>
          ))}
        </div>
        {!main && !native && !direct.oauth[n] && !accounts.length && (
          <p className="req-note">当前尚未配置官方授权，以下为接口参数。</p>
        )}
        <dl>
          <dt>素材</dt>
          <dd>{media}</dd>
          <dt>必填字段</dt>
          <dd>{required.join('、') || '按素材要求填写，无额外必填字段'}</dd>
          {!!optional.length && (
            <>
              <dt>可选字段</dt>
              <dd>{optional.join('、')}</dd>
            </>
          )}
          <dt>本机校验</dt>
          <dd>{limits.join(' · ') || '按平台页面提示核对'}</dd>
          {!!review.length && (
            <>
              <dt>官网另核对</dt>
              <dd>{review.join('、')}</dd>
            </>
          )}
        </dl>
        {main &&
          specFor(id, f as Kind)
            .fields.filter((x) => x.choices)
            .map((x) => (
              <details key={x.key}>
                <summary>
                  {x.label} · {x.choices!.length} 个选项
                </summary>
                <p>{x.choices!.join('、')}</p>
              </details>
            ))}
        <div className={'req-source ' + data.level}>
          <b>
            {data.level === 'entry' ? <FileSearch size={16} /> : <CheckCircle2 size={16} />}
            {levels[data.level]} · {inspected}
          </b>
          <p>{data.note}</p>
        </div>
        <small>
          以上是 Easy GEO
          当前通道的要求。平台的完整限制可能随账号权限变化，实际发布结果请看「支持与验收」。
        </small>
        {global && !main && (
          <a className="link" href={'#direct/' + id}>
            前往海外直连 <ChevronRight size={14} />
          </a>
        )}
      </article>
    )
  }
  return (
    <div className="requirements card">
      <aside>
        <label>
          <Search size={16} />
          <input
            aria-label="搜索投稿参数"
            placeholder="搜索平台或内容类型"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <div className="req-tabs">
          {[
            ['', '全部'],
            ['cn', '国内'],
            ['global', '海外'],
          ].map(([k, title]) => (
            <button key={k} aria-pressed={region === k} onClick={() => setRegion(k)}>
              {title}
            </button>
          ))}
        </div>
        <small>共 {list.length} 个平台</small>
        <nav aria-label="投稿参数平台列表">
          {list.map((o) => (
            <button key={o.id} aria-pressed={p?.id === o.id} onClick={() => select(o.id)}>
              <img src={'/icons/' + o.icon} alt="" />
              {o.name}
              <ChevronRight size={14} />
            </button>
          ))}
        </nav>
      </aside>
      {p ? (
        detail(p.id)
      ) : (
        <div className="req-empty">
          <BookOpen size={29} />
          <p>没有找到平台</p>
          <button
            className="link"
            onClick={() => {
              search('')
              setRegion('')
            }}
          >
            清除筛选
          </button>
        </div>
      )}
    </div>
  )
}
