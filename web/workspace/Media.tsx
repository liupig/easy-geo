import {approve} from './Flow.tsx'
import { ArticleHtml, Crop, Details, type Asset } from './ImageTools.tsx'
import { useState } from 'react'
import {
  mediaIds,
  resolved,
  specFor,
  site,
  type Draft,
  type Platform,
  type Media,
} from '../../src/shared.ts'
import { articlePreview, replaceImages } from '../../src/workspace/format.ts'
import { api } from './api.ts'
import { Panel, Photo, useData, useTask } from './ui.tsx'
export function Preview({
  d,
  platform,
  showCover = true,
}: {
  d: Draft
  platform?: Platform
  showCover?: boolean
}) {
  const [raw, toggle] = useState(false)
  const target = platform ? resolved(d, platform) : d
  const info = target.kind === 'article' ? articlePreview(target.body, platform) : null
  return (
    <div className="ws-preview">
      <b>{target.title}</b>
      {showCover && target.cover && (
        <div className="ws-row">
          <Photo id={target.cover} />
          封面
        </div>
      )}
      {info?.kind === 'markdown' && (
        <button onClick={() => toggle(!raw)}>{raw ? '查看排版' : '查看 Markdown 源码'}</button>
      )}
      {info && (info.kind === 'html' || (info.kind === 'markdown' && !raw)) ? (
        <ArticleHtml html={info.html} images={info.images} />
      ) : (
        <div className="ws-copy">{info?.kind === 'text' ? info.text : target.body}</div>
      )}
      {info && (
        <>
          <small>
            {info.kind.toUpperCase()} · {info.images.length} 处插图
          </small>
          {info.warnings.map((w, i) => (
            <p key={i} className="warn">
              {w}
            </p>
          ))}
          {info.images.map((i, n) => (
            <div key={n} className="ws-row">
              {info.kind === 'text' && i.src.startsWith('media:') && <Photo id={i.src.slice(6)} />}第{' '}
              {i.line} 行 · {i.alt || i.src}
            </div>
          ))}
        </>
      )}
      {target.tags.length > 0 && <small>#{target.tags.join(' #')}</small>}
      {target.summary && <p>摘要 · {target.summary}</p>}
    </div>
  )
}
export function Assets({
  d,
  apply,
  layout,
  close,
}: {
  d: Draft
  layout: (part: Partial<Draft>) => void
  apply: (part: Partial<Draft>, m: Media) => void
  close: () => void
}) {
  const assets = useData<Asset[]>('assets', []),
    t = useTask(),
    [asset, select] = useState<Asset>(),
    [p, pick] = useState<Platform>()
  const [width, w] = useState(1280),
    [height, h] = useState(720),
    [x, sx] = useState(0.5),
    [y, sy] = useState(0.5),
    [zoom, z] = useState(1),
    [seconds, sec] = useState(0)
  const [filter, search] = useState(''),
    [category, sort] = useState(''),
    [template, design] = useState(''),
    [folder, scope] = useState('')
  const visible = assets.data.filter(
    (m) =>
      (!category || (category === 'star' ? !!m.favorite : m.kind === category)) &&
      (!folder || folder === m.folder) &&
      [m.name, m.tags, m.folder].join(' ').toLowerCase().includes(filter.toLowerCase()),
  )
  const covers = d.platforms.filter((id) => specFor(id, d.kind).cover)
  const body = p ? resolved(d, p).body : d.body
  const formatted =
    template === 'lead'
      ? body.replace(/^([^\n]+)/, '> $1\n')
      : template === 'steps'
        ? body
            .split(/\n{2,}/)
            .map((v, i) => '## 第 ' + (i + 1) + ' 步\n\n' + v)
            .join('\n\n')
        : template === 'divide'
          ? body.replace(/\n{2,}/g, '\n\n---\n\n')
          : body
  const preview: Draft = {
    ...d,
    ...(p
      ? { variants: { ...d.variants, [p]: { ...d.variants?.[p], body: formatted } } }
      : { body: formatted }),
  }
  const remote =
    d.kind === 'article'
      ? [
          ...new Set(
            articlePreview(body)
              .images.map((i) => i.src)
              .filter((s) => s.startsWith('https://')),
          ),
        ]
      : []
  function add(m: Media, cover = false) {
    let patch: Partial<Draft>
    if (cover) patch = { cover: m.id }
    else if (d.kind === 'article') patch = { body: body + '\n\n![插图](media:' + m.id + ')' }
    else patch = { media: d.kind === 'video' ? [m.id] : [...new Set([...d.media, m.id])] }
    if (p && (cover || d.kind === 'article'))
      patch = { variants: { ...d.variants, [p]: { ...d.variants?.[p], ...patch } } }
    apply(patch, m)
    close()
  }
  return (
    <Panel title="素材与排版" close={close}>
      {assets.error}
      {t.notice}
      <div className="ws-row">
        <label>
          上传视频或图片
          <input
            type="file"
            accept=".png,.jpeg,.jpg,.mp4,.mov"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (!file) return
              const form = new FormData()
              form.append('file', file)
              void t.run(async () => {
                select(await api<Media>('media', 'POST', form))
                await assets.reload()
              })
            }}
          />
        </label>
        <label>
          应用到
          <select
            value={p ?? ''}
            onChange={(e) => pick((e.target.value || undefined) as Platform | undefined)}
          >
            <option value="">共用稿</option>
            {d.platforms.map((v) => (
              <option key={v} value={v}>
                {site(v).name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {d.kind === 'article' && (
        <details open>
          <summary>排版预览</summary>
          <div className="ws-row">
            <select aria-label="排版模板" value={template} onChange={(e) => design(e.target.value)}>
              <option value="">保留原排版</option>
              <option value="lead">首段导语</option>
              <option value="steps">分步教程</option>
              <option value="divide">段落分隔线</option>
            </select>
            <button
              disabled={!template || !body.trim() || formatted.length > 100000}
              onClick={() => {
                layout(p ? { variants: preview.variants } : { body: formatted })
                design('')
              }}
            >
              应用到正文
            </button>
          </div>
          <Preview d={preview} platform={p} />
        </details>
      )}
      {remote.map((url) => (
        <div key={url} className="ws-line">
          <small>{url}</small>
          <button
            disabled={t.busy}
            onClick={async () => {
              if (await approve('下载选定的外部图片并替换正文中的同源插图？'))
                void t.run(async () => {
                  const m = await api<Media>('assets/import', 'POST', { url, confirmDownload: true })
                  const text = replaceImages(body, new Map([[url, 'media:' + m.id]]), true)
                  apply(
                    p
                      ? { variants: { ...d.variants, [p]: { ...d.variants?.[p], body: text } } }
                      : { body: text },
                    m,
                  )
                  await assets.reload()
                })
            }}
          >
            转存此图到本机
          </button>
        </div>
      ))}
      <div className="ws-row">
        <input
          value={filter}
          placeholder="搜索名称、标签、文件夹"
          onChange={(e) => search(e.target.value)}
        />
        <select aria-label="素材类型" value={category} onChange={(e) => sort(e.target.value)}>
          <option value="">全部素材</option>
          <option value="photo">图片</option>
          <option value="video">视频</option>
          <option value="star">收藏</option>
        </select>
        <select aria-label="素材文件夹" value={folder} onChange={(e) => scope(e.target.value)}>
          <option value="">全部文件夹</option>
          {[...new Set(assets.data.map((m) => m.folder).filter(Boolean))].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <small>{visible.length} 项</small>
      </div>
      <div className="ws-assets">
        {visible.map((m) => (
          <button
            key={m.id}
            className={asset?.id === m.id ? 'ws-selected' : ''}
            onClick={() => select(m)}
          >
            {m.kind === 'photo' ? <Photo id={m.id} /> : <span>视频</span>}
            <small>
              {m.favorite ? '★ ' : ''}
              {m.name}
            </small>
          </button>
        ))}
      </div>
      {!assets.data.length && <p>暂无素材</p>}
      {asset && (
        <>
          <b>{asset.name}</b>
          <Details
            key={asset.id}
            m={asset}
            done={async (v) => {
              select(v)
              await assets.reload()
            }}
          />
          <div className="ws-row">
            {[
              [1080, 1080],
              [1080, 1440],
              [1080, 1920],
              [1280, 720],
            ].map(([a, b], i) => (
              <button
                key={a + 'x' + b}
                onClick={() => {
                  w(a)
                  h(b)
                }}
              >
                {['方形 1∶1', '竖图 3∶4', '竖屏 9∶16', '横屏 16∶9'][i]}
              </button>
            ))}
            <button
              onClick={() => {
                sx(0.5)
                sy(0.5)
                z(1)
              }}
            >
              重置取景
            </button>
          </div>
          <div className="ws-row">
            {((d.kind === 'article' && asset.kind === 'photo') ||
              ((d.kind === 'photo' || d.kind === 'video') && d.kind === asset.kind)) && (
              <button
                className="ws-cta"
                disabled={d.kind === 'photo' && d.media.length >= 9}
                onClick={() => add(asset)}
              >
                {d.kind === 'article' ? '插入到正文末尾' : '使用此素材'}
              </button>
            )}
            {asset.kind === 'photo' &&
              covers.length > 0 &&
              (p
                ? covers.includes(p)
                : covers.some((id) => specFor(id, d.kind).cover === 'required')) && (
                <button onClick={() => add(asset, true)}>设为{p ? site(p).name : '共用'}封面</button>
              )}
            <button
              disabled={t.busy || mediaIds(d).includes(asset.id)}
              title={mediaIds(d).includes(asset.id) ? '当前编辑中的稿件正在使用这份素材' : undefined}
              onClick={async () => {
                if (await approve('确认删除这份本地素材？'))
                  void t.run(async () => {
                    await api('assets/' + asset.id, 'DELETE')
                    select(undefined)
                    await assets.reload()
                  })
              }}
            >
              删除素材
            </button>
          </div>
          <div className="ws-grid">
            <div className="ws-photo">
              {asset.kind === 'photo' ? (
                <Crop
                  id={asset.id}
                  key={asset.id}
                  width={width}
                  height={height}
                  x={x}
                  y={y}
                  zoom={zoom}
                  move={(a, b) => {
                    sx(a)
                    sy(b)
                  }}
                />
              ) : (
                <label>
                  截帧时间（秒）
                  <input
                    type="number"
                    step=".1"
                    min="0"
                    value={seconds}
                    onChange={(e) => sec(+e.target.value)}
                  />
                </label>
              )}
            </div>
            <div className="ws-stack">
              <div className="ws-grid">
                <label>
                  宽度
                  <input type="number" value={width} onChange={(e) => w(+e.target.value)} />
                </label>
                <label>
                  高度
                  <input type="number" value={height} onChange={(e) => h(+e.target.value)} />
                </label>
              </div>
              <label>
                水平位置
                <input
                  type="range"
                  min="0"
                  max="1"
                  step=".01"
                  value={x}
                  onChange={(e) => sx(+e.target.value)}
                />
              </label>
              <label>
                垂直位置
                <input
                  type="range"
                  min="0"
                  max="1"
                  step=".01"
                  value={y}
                  onChange={(e) => sy(+e.target.value)}
                />
              </label>
              <label>
                放大 {zoom} 倍
                <input
                  type="range"
                  min="1"
                  max="4"
                  step=".1"
                  value={zoom}
                  onChange={(e) => z(+e.target.value)}
                />
              </label>
              <button
                disabled={t.busy}
                onClick={() =>
                  t.run(async () => {
                    select(
                      await api<Media>('assets/' + asset.id + '/derive', 'POST', {
                        width,
                        height,
                        x,
                        y,
                        zoom,
                        seconds,
                      }),
                    )
                    await assets.reload()
                    z(1)
                    sx(0.5)
                    sy(0.5)
                  })
                }
              >
                生成新图片并预览
              </button>
            </div>
          </div>
        </>
      )}
    </Panel>
  )
}
