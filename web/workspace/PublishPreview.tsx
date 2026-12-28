import { Poster } from './Uploads.tsx'
import { useState } from 'react'
import { ChevronLeft, ChevronRight, FileVideo, Image, FileText, PencilLine } from 'lucide-react'
import { site, resolved, modeFor, type Draft, type Platform } from '../../src/shared.ts'
import { Preview } from './Media.tsx'
import { Photo } from './ui.tsx'

function Gallery({ media }: { media: string[] }) {
  const [index, setIndex] = useState(0)
  const pos = Math.min(index, media.length - 1)
  return (
    <div className="preview-gallery">
      <Photo key={media[pos]} id={media[pos]} />
      {media.length > 1 && (
        <>
          <span>
            {pos + 1} / {media.length}
          </span>
          <button
            aria-label="上一张图片"
            onClick={() => setIndex((pos + media.length - 1) % media.length)}
          >
            <ChevronLeft size={15} />
          </button>
          <button aria-label="下一张图片" onClick={() => setIndex((pos + 1) % media.length)}>
            <ChevronRight size={15} />
          </button>
        </>
      )}
    </div>
  )
}

export function PublishPreview({
  draft,
  edit,
  disabled,
  videoInfo,
}: {
  draft: Draft
  videoInfo?: string
  edit: (id: Platform) => void
  disabled: boolean
}) {
  const [active, setActive] = useState<Platform>()
  const id = active && draft.platforms.includes(active) ? active : draft.platforms[0]
  const value = id ? resolved(draft, id) : draft
  const changed = id && draft.variants?.[id]
  const empty = !value.body && !value.title && !value.tags.length
  const hasVisual = value.kind === 'photo' || value.kind === 'video'
  const Icon = value.kind === 'photo' ? Image : value.kind === 'video' ? FileVideo : FileText
  return (
    <section className="card preview-panel" aria-label="平台效果预览">
      <div className="section-title">
        <h2>平台效果预览</h2>
        <span className="badge">{changed ? '独立文案' : '共用稿'}</span>
      </div>
      {id && (
        <div className="preview-tabs" role="group" aria-label="平台预览切换">
          {draft.platforms.map((p) => (
            <button
              key={p}
              aria-label={'预览' + site(p).name}
              aria-pressed={p === id}
              onClick={() => setActive(p)}
            >
              {site(p).name}
            </button>
          ))}
        </div>
      )}
      <div className={'preview-sheet preview-' + value.kind}>
        {id && (
          <div className="preview-meta">
            <img src={'/icons/' + site(id).icon} alt="" />
            {site(id).name}
            <small>
              {modeFor(id, draft.kind) === 'draft' ? '仅存草稿' : changed ? '平台稿' : '默认稿'}
            </small>
          </div>
        )}
        {value.kind === 'photo' && !!value.media.length ? (
          <Gallery key={value.media.join(',')} media={value.media} />
        ) : value.cover ? (
          <div className="preview-gallery">
            <Photo id={value.cover} />
          </div>
        ) : value.kind === 'video' && value.media.length ? (
          <Poster key={value.media[0]} id={value.media[0]} info={videoInfo} />
        ) : (
          (hasVisual || empty) && (
            <div className="preview-empty">
              <Icon size={30} strokeWidth={1.5} />
              {value.kind === 'video' && value.media.length
                ? videoInfo || '已添加视频'
                : hasVisual
                  ? '暂无素材'
                  : '暂无内容'}
            </div>
          )
        )}
        {(!empty || value.cover) && <Preview key={id} d={draft} platform={id} showCover={false} />}
      </div>
      {id && (
        <div className="preview-edit">
          <button className="link" disabled={disabled} onClick={() => edit(id)}>
            <PencilLine size={13} />
            微调文案
          </button>
        </div>
      )}
    </section>
  )
}
