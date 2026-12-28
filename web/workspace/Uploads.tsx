import { useState, useEffect } from 'react'
import { FileVideo } from 'lucide-react'
export type Progress = { name: string; percent: number }
export async function uploadLocal<T>(
  path: string,
  body: FormData,
  name: string,
  update: (p?: Progress) => void,
) {
  update({ name, percent: 0 })
  try {
    return await new Promise<T>((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', '/api/' + path)
      xhr.setRequestHeader('X-Easy-Geo', 'web')
      xhr.responseType = 'json'
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) update({ name, percent: Math.floor((e.loaded / e.total) * 100) })
      }
      xhr.onerror = xhr.onabort = () => reject(Error('与本机服务连接中断，请检查素材库'))
      xhr.onload = () =>
        xhr.status >= 200 && xhr.status < 300 && xhr.response
          ? resolve(xhr.response)
          : reject(Error(xhr.response?.error || '无法导入素材'))
      xhr.send(body)
    })
  } finally {
    update()
  }
}
export function UploadProgress({ name, percent }: Progress) {
  return (
    <div className="upload-status" role="status">
      <b>{percent === 100 ? '正在校验素材' : '正在导入本机 · ' + percent + '%'}</b>
      <span>{name}</span>
      <progress max={100} value={percent} />
    </div>
  )
}
export function Verification() {
  const [url, set] = useState('')
  useEffect(() => {
    const abort = new AbortController()
    let previous = '',
      timer: number
    async function refresh() {
      try {
        const r = await fetch('/api/verification/douyin', {
          headers: { 'X-Easy-Geo': 'web' },
          signal: abort.signal,
        })
        if (r.status !== 200) return
        const b = await r.blob()
        if (abort.signal.aborted) return
        URL.revokeObjectURL(previous)
        set((previous = URL.createObjectURL(b)))
      } catch {
      } finally {
        if (!abort.signal.aborted) timer = window.setTimeout(refresh, 3000)
      }
    }
    void refresh()
    return () => {
      abort.abort()
      clearTimeout(timer)
      URL.revokeObjectURL(previous)
    }
  }, [])
  return url ? (
    <img src={url} alt="抖音官网扫码验证" className="verification-image" />
  ) : (
    <small>正在获取官网验证画面…</small>
  )
}
export function Poster({ id, info }: { id: string; info?: string }) {
  const [src, set] = useState('')
  useEffect(() => {
    let url = ''
    const c = new AbortController()
    fetch('/api/assets/' + id + '/poster', { signal: c.signal, headers: { 'X-Easy-Geo': 'web' } })
      .then((r) => (r.ok ? r.blob() : undefined))
      .then((b) => {
        if (b && !c.signal.aborted) set((url = URL.createObjectURL(b)))
      })
      .catch(() => {})
    return () => {
      c.abort()
      URL.revokeObjectURL(url)
    }
  }, [id])
  return src ? (
    <figure className="clip-still">
      <img src={src} alt="本地视频画面" />
      <figcaption>
        <FileVideo size={14} />
        {info || '视频预览'}
      </figcaption>
    </figure>
  ) : (
    <div className="preview-empty">
      <FileVideo size={28} />
      {info || '已添加视频'}
    </div>
  )
}
