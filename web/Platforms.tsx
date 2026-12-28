import { useState, type ReactNode } from 'react'
import { Search, X, Globe2, ChevronDown } from 'lucide-react'
import {
  catalog,
  groups,
  regions,
  type Account,
  type Group,
  type Region,
  type Platform,
} from '../src/shared.ts'
import type { Profile } from '../src/workspace/contracts.ts'
import './platforms.css'

type RowsProps = {
  platforms: typeof catalog
  manage?: boolean
  render: (id: Platform, manage: boolean) => ReactNode
}
const ids = Object.keys(groups) as Group[]
const buckets = (items: typeof catalog) =>
  ids.map((id) => ({ id, items: items.filter((p) => p.group === id) })).filter((g) => g.items.length)

export function PlatformRows({ platforms, manage = false, render }: RowsProps) {
  if (!manage) return <div className="picker">{platforms.map((p) => render(p.id, false))}</div>
  const sets = buckets(platforms)
  return (
    <div className="directory">
      {sets.map(({ id, items }) => (
        <section key={id} aria-label={groups[id]} className="platform-group">
          {sets.length > 1 && (
            <h3>
              {groups[id]} <span>{items.length}</span>
            </h3>
          )}
          <div className="accounts">{items.map((p) => render(p.id, manage))}</div>
        </section>
      ))}
    </div>
  )
}

export function PlatformDirectory({
  platforms,
  accounts,
  profiles,
  direct = [],
  render,
}: {
  platforms: typeof catalog
  accounts: Account[]
  profiles: Profile[]
  direct?: Platform[]
  render: RowsProps['render']
}) {
  const [group, choose] = useState<Group>()
  const [region, setRegion] = useState<Region | ''>('')
  const [term, search] = useState('')
  const [connected, onlyConnected] = useState(false)
  const key = term.trim().toLowerCase()
  const online = profiles.filter((a) => a.state === 'connected')
  const logged = new Set([
    ...direct,
    ...online.map((a) => a.platform),
    ...accounts.filter((a) => a.state === 'connected').map((a) => a.id),
  ])
  const filtered = platforms.filter(
    (p) =>
      (!region || p.region === region) &&
      (!connected || logged.has(p.id)) &&
      [
        p.name,
        p.id,
        groups[p.group],
        regions[p.region],
        p.provider === 'buffer' ? 'Buffer' : '',
        ...profiles.filter((a) => a.platform === p.id).map((a) => a.label),
      ].some((s) => s.toLowerCase().includes(key)),
  )
  const matches = filtered.filter((p) => !group || p.group === group)
  const reset = () => {
    search('')
    choose(undefined)
    setRegion('')
    onlyConnected(false)
  }
  return (
    <>
      <div className="directory-tools">
        <div className="group-filter" role="group" aria-label="筛选平台分类">
          <button aria-pressed={!group} onClick={() => choose(undefined)}>
            全部 <span>{filtered.length}</span>
          </button>
          {ids.map((id) => (
            <button key={id} aria-pressed={group === id} onClick={() => choose(id)}>
              {groups[id]} <span>{filtered.filter((p) => p.group === id).length}</span>
            </button>
          ))}
        </div>
        <div className="account-find">
          <div className="find-box">
            <Search size={16} />
            <input
              type="search"
              aria-label="搜索平台"
              placeholder="搜索平台或账号备注"
              value={term}
              onChange={(e) => search(e.target.value)}
            />
            {term && (
              <button aria-label="清除搜索" onClick={() => search('')}>
                <X size={15} />
              </button>
            )}
          </div>
          <div className="region-filter">
            <Globe2 size={15} />
            <select
              aria-label="筛选地区"
              value={region}
              onChange={(e) => setRegion(e.target.value as Region | '')}
            >
              <option value="">全部地区</option>
              {Object.entries(regions).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
            <ChevronDown size={14} />
          </div>
          <label>
            <input
              type="checkbox"
              checked={connected}
              onChange={(e) => onlyConnected(e.target.checked)}
            />
            仅已连接
          </label>
        </div>
      </div>
      <div className="directory-summary">
        <span aria-live="polite">
          显示 {matches.length} 个平台 · 已连接 {matches.filter((p) => logged.has(p.id)).length} 个
        </span>
      </div>
      {matches.length ? (
        <PlatformRows platforms={matches} render={render} manage />
      ) : (
        <section className="card empty">
          <h2>没有符合条件的平台</h2>
          <button className="link" onClick={reset}>
            清除筛选
          </button>
        </section>
      )}
      <section className="card platform-overview">
        <h2>平台状态 · {platforms.length}</h2>
        <div>
          {platforms.map((p) => {
            const connected = logged.has(p.id)
            return (
              <button
                key={p.id}
                aria-label={p.name + (connected ? '已连接' : '未连接') + '，查看账号'}
                onClick={() => {
                  reset()
                  search(p.name)
                  document.querySelector('.directory-tools')?.scrollIntoView({ block: 'start' })
                }}
              >
                <span>{p.name}</span>
                <i className={'dot ' + (connected ? 'connected' : '')} />
              </button>
            )
          })}
        </div>
      </section>
    </>
  )
}
