import { useEffect, useState, useRef } from 'react'
import type { Media } from '../../src/shared.ts'
import { api } from './api.ts'
import { useTask, useData } from './ui.tsx'

export type Asset = Media & { tags?: string; folder?: string; favorite?: number }
export function Details({ m, done }: { m: Asset; done: (v: Asset) => Promise<void> }) {
  const [name, rename] = useState(m.name),
    [tags, setTags] = useState(m.tags || ''),
    [folder, move] = useState(m.folder || ''),
    [favorite, star] = useState(!!m.favorite)
  const refs = useData<string[]>('assets/' + m.id + '/references', []),
    t = useTask()
  return (
    <div className="ws-box ws-stack">
      {refs.error}
      {t.notice}
      <div className="ws-grid">
        <label>
          素材名称
          <input value={name} maxLength={200} onChange={(e) => rename(e.target.value)} />
        </label>
        <label>
          文件夹
          <input
            value={folder}
            maxLength={60}
            placeholder="未分类"
            onChange={(e) => move(e.target.value)}
          />
        </label>
        <label>
          素材标签
          <input
            value={tags}
            maxLength={300}
            placeholder="用逗号分隔"
            onChange={(e) => setTags(e.target.value)}
          />
        </label>
        <label className="ws-check">
          <input type="checkbox" checked={favorite} onChange={(e) => star(e.target.checked)} />
          收藏
        </label>
      </div>
      <div className="ws-between">
        <small>
          {(m.size / 1024 / 1024).toFixed(2)} MB ·{' '}
          {refs.data.length ? '引用于 ' + refs.data.join('、') : '暂无已保存的引用'}
        </small>
        <button
          disabled={t.busy}
          onClick={() =>
            t.run(async () => {
              await api('assets/' + m.id, 'PATCH', { name, folder, tags, favorite })
              await done({ ...m, name, folder, tags, favorite: Number(favorite) })
            })
          }
        >
          保存素材信息
        </button>
      </div>
    </div>
  )
}
type CropProps = {
  id: string
  width: number
  height: number
  x: number
  y: number
  zoom: number
  move: (x: number, y: number) => void
}
export function Crop({ id, width, height, x, y, zoom, move }: CropProps) {
  const ref = useRef<HTMLCanvasElement>(null),
    [img, show] = useState<HTMLImageElement>(),
    [error, fail] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    let url = ''
    void (async () => {
      const r = await fetch('/api/assets/' + id, {
        headers: { 'X-Easy-Geo': 'web' },
        signal: controller.signal,
      })
      if (!r.ok) throw Error()
      const b = await r.blob()
      if (controller.signal.aborted) return
      const image = new Image()
      image.src = url = URL.createObjectURL(b)
      await image.decode()
      if (!controller.signal.aborted) show(image)
    })().catch(() => {
      if (!controller.signal.aborted) fail(true)
    })
    return () => {
      controller.abort()
      URL.revokeObjectURL(url)
    }
  }, [id])
  const w = img?.naturalWidth ?? 1,
    h = img?.naturalHeight ?? 1
  const scale = Math.min(w / width, h / height) / zoom,
    cw = Math.max(1, Math.floor(width * scale)),
    ch = Math.max(1, Math.floor(height * scale))
  const valid = width >= 100 && height >= 100 && width <= 4096 && height <= 4096
  useEffect(() => {
    if (!valid || !ref.current || !img) return
    const c = ref.current,
      k = Math.min(1, 900 / Math.max(width, height))
    c.width = width * k
    c.height = height * k
    c.getContext('2d')?.drawImage(
      img,
      Math.round((w - cw) * x),
      Math.round((h - ch) * y),
      cw,
      ch,
      0,
      0,
      c.width,
      c.height,
    )
  }, [img, width, height, cw, ch, x, y, valid])
  const drag = useRef<{ x: number; y: number; a: number; b: number } | null>(null)
  const clamp = (n: number) => Math.min(1, Math.max(0, n))
  return (
    <div className="ws-stack">
      {error ? (
        '图片解码失败'
      ) : !valid ? (
        '宽高应为 100 至 4096 像素'
      ) : (
        <>
          <canvas
            ref={ref}
            className="crop-canvas"
            aria-label="裁剪效果预览"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              drag.current = { x, y, a: e.clientX, b: e.clientY }
            }}
            onLostPointerCapture={() => (drag.current = null)}
            onPointerMove={(e) => {
              const v = drag.current
              if (!v || !e.currentTarget.hasPointerCapture(e.pointerId)) return
              const r = e.currentTarget.getBoundingClientRect()
              move(
                w === cw ? x : clamp(v.x - ((e.clientX - v.a) * cw) / r.width / (w - cw)),
                h === ch ? y : clamp(v.y - ((e.clientY - v.b) * ch) / r.height / (h - ch)),
              )
            }}
          />
          <small>
            {img ? w + ' × ' + h + ' → ' + width + ' × ' + height + ' · 拖动调整取景' : '正在载入图片…'}
          </small>
        </>
      )}
    </div>
  )
}
export function ArticleHtml({ html, images }: { html: string; images: { src: string; alt: string }[] }) {
  const ref = useRef<HTMLDivElement>(null)
  const key = JSON.stringify(images)
  useEffect(() => {
    const urls: string[] = [],
      controller = new AbortController()
    ref.current?.querySelectorAll('strong').forEach((node) => {
      const index = node.dataset.figure
      if (!index) return
      const i = images[Number(index) - 1]
      if (!i || !/^media:[a-f0-9-]{36}$/i.test(i.src)) return
      fetch('/api/assets/' + i.src.slice(6), {
        headers: { 'X-Easy-Geo': 'web' },
        signal: controller.signal,
      })
        .then((r) => {
          if (!r.ok) throw Error()
          return r.blob()
        })
        .then((blob) => {
          if (controller.signal.aborted) return
          const image = new Image()
          image.alt = i.alt || '插图'
          image.src = URL.createObjectURL(blob)
          urls.push(image.src)
          node.replaceChildren(image)
        })
        .catch(() => {
          if (!controller.signal.aborted) node.textContent = '图片无法载入'
        })
    })
    return () => {
      controller.abort()
      urls.forEach((u) => URL.revokeObjectURL(u))
    }
  }, [key, html])
  return <div ref={ref} className="article-render" dangerouslySetInnerHTML={{ __html: html }} />
}
