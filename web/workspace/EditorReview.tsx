import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, MonitorCheck, RefreshCw } from 'lucide-react'
import { formatName, type Overview } from '../../src/direct/catalog.ts'
import { site } from '../../src/shared.ts'
import { api } from './api.ts'
import './editor-review.css'

type Editor = NonNullable<Overview['editors']>[number]
type Display = { frame: string; src: string }
type Point = { x: number; y: number }
type Action =
  { type: 'frame' | 'finish' } | ({ type: 'scroll' | 'click'; frame: string; dy?: number } & Point)

function Screen({ item, refresh }: { item: Editor; refresh: () => Promise<void> }) {
  const address = 'direct/results/' + encodeURIComponent(item.id) + '/editor'
  const [display, setDisplay] = useState<Display>()
  const [message, notify] = useState('')
  const [busy, setBusy] = useState(false)
  const [closing, close] = useState(false)
  const lock = useRef(false)
  const mounted = useRef(true)
  const point = useRef<Point>({ x: 0.5, y: 0.5 })
  const image = useRef<HTMLImageElement>(null)
  const pos = (clientX: number, clientY: number) => {
    const rect = image.current!.getBoundingClientRect()
    const ratio = (n: number) => Math.max(0, Math.min(0.999999, n))
    return { x: ratio((clientX - rect.left) / rect.width), y: ratio((clientY - rect.top) / rect.height) }
  }
  async function run(action: Action) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    try {
      if (action.type !== 'frame') {
        const response = await api<{ checking?: boolean }>(address, 'POST', action)
        if (action.type === 'finish') {
          setDisplay(undefined)
          await refresh()
          return
        }
        if (response.checking) {
          setDisplay(undefined)
          notify('已点击提交，正在核对 YouTube 的发布记录。请勿重复提交。若官网还需要确认，可刷新画面继续。')
          return
        }
        await new Promise((r) => setTimeout(r, 520))
      }
      if (!mounted.current) return
      const { jpeg, frame } = await api<{ jpeg: string; frame: string }>(address, 'POST', {
        type: 'frame',
      })
      if (!mounted.current) return
      const bytes = Uint8Array.from(atob(jpeg), (x) => x.charCodeAt(0))
      const src = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }))
      setDisplay({ frame, src })
      notify('')
    } catch (e) {
      if (mounted.current) {
        setDisplay(undefined)
        notify((e as Error).message + ' 若已点击发布，请先查回执，避免重发。')
      }
    } finally {
      lock.current = false
      if (mounted.current) setBusy(false)
    }
  }
  useEffect(() => {
    mounted.current = true
    void run({ type: 'frame' })
    return () => {
      mounted.current = false
    }
  }, [address])
  useEffect(
    () => () => {
      if (display) URL.revokeObjectURL(display.src)
    },
    [display],
  )
  useEffect(() => {
    if (!display || closing) return
    const timer = setInterval(() => {
      if (!document.hidden && image.current?.getClientRects().length) void run({ type: 'frame' })
    }, 4500)
    return () => clearInterval(timer)
  }, [display, closing])
  function scroll(dy: number) {
    if (display) void run({ type: 'scroll', frame: display.frame, ...point.current, dy })
  }
  return (
    <div className="editor-screen">
      <p>画面来自本机后台浏览器。直接点击画面操作官网控件，发布前请核对账号、受众和可见范围。</p>
      <div className="editor-tools">
        <button type="button" disabled={busy} onClick={() => void run({ type: 'frame' })}>
          <RefreshCw size={15} />
          刷新画面
        </button>
        <button type="button" disabled={busy || !display} onClick={() => scroll(-380)}>
          <ArrowUp size={15} />
          上滚
        </button>
        <button type="button" disabled={busy || !display} onClick={() => scroll(380)}>
          <ArrowDown size={15} />
          下滚
        </button>
        <button type="button" className="editor-end" disabled={busy} onClick={() => close(!closing)}>
          结束核对
        </button>
      </div>
      {closing && (
        <div className="editor-tools">
          <span>结束会关闭这次后台编辑器，不会自动提交或撤回。未保存的内容可能丢失。</span>
          <button type="button" disabled={busy} onClick={() => close(false)}>
            继续核对
          </button>
          <button type="button" disabled={busy} onClick={() => void run({ type: 'finish' })}>
            确认结束
          </button>
        </div>
      )}
      {message && <p role="status">{message}</p>}
      {!display && busy && <p role="status">正在读取官网编辑器…</p>}
      {display && (
        <div className="editor-view" aria-busy={busy}>
          <img
            key={display.frame}
            ref={image}
            src={display.src}
            alt="当前投稿的官网编辑器"
            draggable={false}
            onPointerMove={(e) => {
              point.current = pos(e.clientX, e.clientY)
            }}
            onClick={(e) => {
              if (closing || busy) return
              const at = pos(e.clientX, e.clientY)
              point.current = at
              void run({ type: 'click', frame: display.frame, ...at })
            }}
          />
        </div>
      )}
      <small>
        将鼠标移到要滚动的区域，再用上滚或下滚按钮。
        {item.network === 'youtube'
          ? '提交后请等待系统核对频道记录。核对完成后画面会自动关闭。'
          : '完成后请结束核对并查看发布记录。'}
      </small>
    </div>
  )
}

export function EditorReviews({
  items,
  refresh,
}: {
  items: Overview['editors']
  refresh: () => Promise<void>
}) {
  const [active, select] = useState('')
  if (!items?.length) return null
  return (
    <section className="editor-reviews" aria-label="待你确认">
      <h3>
        <MonitorCheck size={19} />
        待你确认 <span>{items.length}</span>
      </h3>
      {items.map((item) => (
        <div key={item.id} className="editor-review">
          <button
            className="editor-toggle"
            type="button"
            aria-expanded={active === item.id}
            onClick={() => select(active === item.id ? '' : item.id)}
          >
            <b>
              {site(item.network).name} · {formatName(item.network, item.format)} · {item.label}
            </b>
            <small>
              请在 {new Date(item.expires).toLocaleTimeString('zh-CN', { hour12: false })} 前完成
            </small>
            {active === item.id ? (
              <>
                收起画面 <ChevronUp size={16} />
              </>
            ) : (
              <>
                查看并确认 <ChevronDown size={16} />
              </>
            )}
          </button>
          {active === item.id && <Screen item={item} refresh={refresh} />}
        </div>
      ))}
    </section>
  )
}
