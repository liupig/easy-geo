import { useState, useEffect, useRef, type ReactNode } from 'react'
import { Flow } from './Flow.tsx'
import { api } from './api.ts'
import { status } from '../../src/shared.ts'

export const when = (ms?: number | null) =>
  ms ? new Date(ms).toLocaleString('zh-CN', { hour12: false }) : '未记录'
export function wall(t = Date.now(), zone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(t))
  const v = (key: string) => parts.find((x) => x.type === key)?.value
  return v('year') + '-' + v('month') + '-' + v('day') + 'T' + v('hour') + ':' + v('minute')
}
export function state(s: string) {
  const labels: Record<string, string> = {
    ...status,
    planned: '待执行',
    paused: '已暂停',
    changing: '变更中',
    uncertain: '变更待核实',
    reserved: '远端已预约',
    mismatch: '远端时间不符',
    unknown: '待核实',
    private: '仅自己',
    public: '公开',
    restricted: '受限',
    approved: '审核通过',
    pending: '审核中',
    denied: '审核未通过',
  }
  return labels[s] ?? s
}
export function Panel({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  return (
    <Flow title={title} close={close}>
      {children}
    </Flow>
  )
}
export function useTask() {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const lock = useRef(false)
  async function run(fn: () => Promise<unknown>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return {
    run,
    busy,
    notice: error ? (
      <div className="ws-alert" role="alert">
        {error}
      </div>
    ) : busy ? (
      <p role="status">处理中…</p>
    ) : null,
  }
}
export function useData<T>(path: string, initial: T, interval = 0, revision = 0) {
  const [data, set] = useState<T>(initial),
    [error, fail] = useState('')
  const seq = useRef(0)
  async function reload() {
    const n = ++seq.current
    try {
      const value = await api<T>(path)
      if (n === seq.current) {
        set(value)
        fail('')
      }
    } catch (e) {
      if (n === seq.current) fail((e as Error).message)
    }
  }
  useEffect(() => {
    void reload()
    const id = interval ? setInterval(reload, interval) : undefined
    return () => {
      ++seq.current
      clearInterval(id)
    }
  }, [path, interval, revision])
  return { data, set, reload, error: error ? <div className="ws-alert">{error}</div> : null }
}
export const lines = (s: string) =>
  s
    .split(/[，,\n]/)
    .map((v) => v.trim())
    .filter(Boolean)
export function download(name: string, value: unknown) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }))
  a.download = name + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
export function Photo({ id }: { id: string }) {
  const [url, set] = useState('')
  useEffect(() => {
    let live = true,
      object = ''
    fetch('/api/assets/' + id, { headers: { 'X-Easy-Geo': 'web' } })
      .then((r) => {
        if (!r.ok) throw Error()
        return r.blob()
      })
      .then((blob) => {
        if (live) set((object = URL.createObjectURL(blob)))
      })
      .catch(() => set(''))
    return () => {
      live = false
      URL.revokeObjectURL(object)
    }
  }, [id])
  return url ? <img src={url} loading="lazy" alt="素材预览" /> : null
}
