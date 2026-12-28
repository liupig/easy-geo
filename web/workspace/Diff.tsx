import { useState } from 'react'
import type { Revision } from '../../src/workspace/contracts.ts'
import { useData, when } from './ui.tsx'
export function lineDiff(left: string, right: string) {
  const a = left.split('\n'),
    b = right.split('\n')
  let start = 0,
    end = 0
  while (start < a.length && a[start] === b[start]) start++
  while (end < Math.min(a.length, b.length) - start && a[a.length - 1 - end] === b[b.length - 1 - end])
    end++
  const x = a.slice(start, a.length - end),
    y = b.slice(start, b.length - end)
  if ((x.length + 1) * (y.length + 1) > 200000)
    return [
      { op: '-', text: x.join('\n') },
      { op: '+', text: y.join('\n') },
    ]
  const w = y.length + 1,
    l = new Uint32Array((x.length + 1) * w)
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--)
      l[i * w + j] =
        x[i] === y[j] ? 1 + l[(i + 1) * w + j + 1] : Math.max(l[(i + 1) * w + j], l[i * w + j + 1])
  const out: { op: string; text: string }[] = []
  let i = 0,
    j = 0
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      i++
      j++
      continue
    }
    if (j >= y.length || (i < x.length && l[(i + 1) * w + j] >= l[i * w + j + 1]))
      out.push({ op: '-', text: x[i++] })
    else out.push({ op: '+', text: y[j++] })
  }
  return out
}
function Compared({ id, to }: { id: string; to: Revision }) {
  const base = useData<Revision | null>('revisions/' + id, null)
  if (!base.data || base.data.id !== id) return base.error || <small>正在读取版本…</small>
  const content = (r: Revision): Record<string, unknown> => ({ ...r.content, locks: r.locks })
  const a = content(base.data),
    b = content(to)
  const names: Record<string, string> = {
    body: '正文',
    title: '标题',
    tags: '标签',
    variants: '平台独立稿',
    platforms: '发布平台',
    media: '附件',
    cover: '封面',
    locks: '锁定事实',
    brief: '创作说明',
  }
  const str = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v ?? '', null, 2))
  const changes = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
    (k) => str(a[k]) !== str(b[k]),
  )
  return (
    <div className="ws-stack">
      <small>对比版本 → 当前所选版本 · {changes.length} 个字段变化</small>
      {changes.map((k) => (
        <div key={k}>
          <b>{names[k] || k}</b>
          {lineDiff(str(a[k]), str(b[k])).map((v, i) => (
            <pre className={v.op === '-' ? 'diff-del' : 'diff-add'} key={i}>
              {v.op + ' ' + v.text}
            </pre>
          ))}
        </div>
      ))}
    </div>
  )
}
export function RevisionDiff({ all, to }: { all: Revision[]; to: Revision }) {
  const [id, pick] = useState(to.parent || all.find((v) => v.id !== to.id)?.id || '')
  if (all.length < 2) return null
  return (
    <details>
      <summary>版本差异对比</summary>
      <label>
        对比版本
        <select value={id} onChange={(e) => pick(e.target.value)}>
          {all.map(
            (v, n) =>
              v.id !== to.id && (
                <option value={v.id} key={v.id}>
                  第 {all.length - n} 版 · {when(v.created)}
                </option>
              ),
          )}
        </select>
      </label>
      {id && <Compared id={id} to={to} />}
    </details>
  )
}
