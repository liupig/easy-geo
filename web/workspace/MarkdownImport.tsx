import { useMemo, useState } from 'react'
import { FileText, FolderOpen, ImagePlus } from 'lucide-react'
import { type Draft, type Media, type Platform, site, resolved } from '../../src/shared.ts'
import {
  planMarkdown,
  importMarkdown,
  markdownFile,
  imageFile,
  matchImage,
} from '../../src/workspace/markdown-import.ts'
import { articlePreview } from '../../src/workspace/format.ts'
import { localImage } from '../../src/workspace/markdown-images.ts'
import { Panel, useTask } from './ui.tsx'
import { ArticleHtml } from './ImageTools.tsx'
import { api } from './api.ts'
import './markdown.css'

type Props = { draft: Draft; apply: (patch: Partial<Draft>, items: Media[]) => void }
const filename = (f: File) => f.webkitRelativePath || f.name
export function MarkdownImport({ draft, apply }: Props) {
  const [open, show] = useState(false)
  const info = useMemo(() => articlePreview(draft.body), [draft.body])
  const count = info.images.length
  const missing = info.images.filter((i) => localImage(i.src)).length
  return (
    <div className="md-import">
      <div className="md-actions">
        <button type="button" className="secondary" onClick={() => show(true)}>
          <FileText size={16} />
          导入 Markdown
        </button>
        <small>
          {missing
            ? '有 ' + missing + ' 处本地图片待匹配'
            : draft.kind === 'photo'
              ? '自动按正文顺序提取配图'
              : '自动匹配本地插图，保留原位置'}
        </small>
      </div>
      {count > 0 && draft.kind === 'article' && (
        <details className="md-proof">
          <summary>预览正文 · {count} 处插图</summary>
          {info.warnings.map((w, i) => (
            <p key={i} className="warn">
              {w}
            </p>
          ))}
          <ArticleHtml html={info.html} images={info.images} />
        </details>
      )}
      {open && <ImportDialog draft={draft} apply={apply} close={() => show(false)} />}
    </div>
  )
}
function ImportDialog({ draft, apply, close }: Props & { close: () => void }) {
  const t = useTask()
  const kind = draft.kind === 'photo' ? 'photo' : 'article'
  const [id, target] = useState<Platform | ''>('')
  const current = id ? resolved(draft, id) : draft
  const [files, choose] = useState<File[]>([])
  const [doc, setDoc] = useState<File>()
  const [source, setSource] = useState<string>()
  const [progress, report] = useState('')
  const documents = files.filter((f) => markdownFile.test(f.name))
  const text = source ?? current.body
  const maxPhotos = draft.youtubeWeb ? 10 : 9
  const plan = useMemo(() => {
    if (!text) return
    try {
      const content = planMarkdown(text, kind, maxPhotos)
      const images = files.filter((f) => imageFile.test(f.name))
      const matches = content.paths.map((path) => matchImage(path, doc ? filename(doc) : '', images))
      const missing = content.paths.filter((_, i) => !matches[i])
      const oversized = matches.find((m) => m && m.size > 20 * 1024 * 1024)
      if (oversized) throw Error(oversized.name + ' 超过单张 20 MB 的上限')
      const mapped = new Map<File, string>()
      matches.forEach((m, i) => {
        if (m && mapped.has(m) && mapped.get(m) !== content.paths[i] && !m.webkitRelativePath)
          throw Error('有多处路径指向同名图片，请选择包含原目录结构的文件夹')
        if (m) mapped.set(m, content.paths[i])
      })
      return { content, matches, missing }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [text, kind, doc, files, maxPhotos])
  async function read(file?: File) {
    if (file && file.size > 500000) throw Error('Markdown 文件过大，请分篇导入')
    const value = file ? await file.text() : undefined
    setSource(value)
    setDoc(file)
  }
  function select(list: FileList | null, folder: boolean) {
    const selected = Array.from(list ?? []).filter(
      (f) => imageFile.test(f.name) || markdownFile.test(f.name),
    )
    if (!selected.length) return
    void t.run(async () => {
      if (!folder && new Set(selected.map((f) => f.name.normalize('NFC'))).size !== selected.length)
        throw Error('选中了多个同名文件，请改为选择包含原目录结构的文件夹')
      const docs = selected.filter((f) => markdownFile.test(f.name))
      const merged = new Map((folder && docs.length ? [] : files).map((f) => [filename(f), f]))
      for (const f of selected) merged.set(filename(f), f)
      if (docs.length) await read(docs.length === 1 ? docs[0] : undefined)
      choose([...merged.values()])
      report('')
    })
  }
  async function load() {
    if (!plan?.content || plan.missing.length) return
    const items = new Map<File, Media>()
    const ids: string[] = []
    for (const file of plan.matches) {
      if (!file) throw Error('缺少图片')
      if (!items.has(file)) {
        report('正在转存 ' + (items.size + 1) + ' / ' + plan.matches.length + ' 张图片')
        const data = new FormData()
        data.append('file', file, file.name)
        items.set(file, await api<Media>('markdown/image', 'POST', data))
      }
      ids.push(items.get(file)!.id)
    }
    const result = importMarkdown(text, kind, ids, maxPhotos)
    const title = result.title || current.title || doc?.name.replace(markdownFile, '') || ''
    const base = { body: result.body, title }
    apply(
      id
        ? { variants: { ...draft.variants, [id]: { ...draft.variants?.[id], ...base } } }
        : { ...base, media: result.media },
      [...items.values()],
    )
    close()
  }
  return (
    <Panel
      title="导入 Markdown"
      close={() => {
        if (!t.busy) close()
      }}
    >
      {kind === 'article' && draft.platforms.length > 0 && (
        <label>
          导入到
          <select value={id} disabled={t.busy} onChange={(e) => target(e.target.value as Platform | '')}>
            <option value="">共用稿</option>
            {draft.platforms.map((p) => (
              <option key={p} value={p}>
                {site(p).name}独立稿
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="md-pickers">
        <label>
          <FolderOpen size={20} />
          选择稿件文件夹
          <input
            aria-label="选择稿件文件夹"
            type="file"
            disabled={t.busy}
            multiple
            ref={(el) => {
              el?.setAttribute('webkitdirectory', '')
            }}
            onChange={(e) => {
              select(e.target.files, true)
              e.target.value = ''
            }}
          />
        </label>
        <label>
          <ImagePlus size={20} />
          选择 MD 或补充图片
          <input
            aria-label="选择 MD 或补充图片"
            type="file"
            multiple
            disabled={t.busy}
            accept=".md,.markdown,.mdown,.png,.jpg,.jpeg,.webp,.gif,.avif"
            onChange={(e) => {
              select(e.target.files, false)
              e.target.value = ''
            }}
          />
        </label>
      </div>
      <small>
        选择包含稿件和图片的文件夹，或同时选择文件。只转存引用到的图片。已粘贴正文时，可直接补充图片。
      </small>
      {documents.length > 1 && (
        <label>
          Markdown 文件
          <select
            disabled={t.busy}
            value={doc ? filename(doc) : ''}
            onChange={(e) => {
              const chosen = documents.find((f) => filename(f) === e.target.value)
              void t.run(() => read(chosen))
            }}
          >
            <option value="">{current.body ? '使用编辑器正文' : '请选择稿件'}</option>
            {documents.map((f) => (
              <option key={filename(f)}>{filename(f)}</option>
            ))}
          </select>
        </label>
      )}
      {plan?.error && (
        <p role="alert" className="warn">
          {plan.error}
        </p>
      )}
      {plan?.content && (
        <div className="md-review">
          <b>{doc ? filename(doc) : '当前编辑器正文'}</b>
          <span>
            {plan.content.images.length} 处插图 · 匹配 {plan.matches.length - plan.missing.length} /{' '}
            {plan.matches.length} 张本地图片
          </span>
          {plan.missing.map((path) => (
            <small key={path} className="warn">
              缺少图片「{path}」
            </small>
          ))}
          {!!plan.content.remote && (
            <small>另有 {plan.content.remote} 处外链图片，请在「已上传文件」中转存后再发布。</small>
          )}
          {plan.content.paths.map((path, i) =>
            plan.matches[i] ? <small key={path}>✓ {path}</small> : null,
          )}
        </div>
      )}
      <small>
        {kind === 'article'
          ? '正文图片保留原位置，同一图片只存一份。'
          : '图文按首次出现顺序配图，重复引用合并，最多 ' + maxPhotos + ' 张。'}{' '}
        支持 JPG、PNG 和静态 WebP、GIF、AVIF。
      </small>
      {!id && Object.values(draft.variants ?? {}).some((v) => v?.body !== undefined) && (
        <small className="warn">已有独立正文会保留，不随共用稿更改。</small>
      )}
      {t.notice}
      <div className="ws-row">
        <button
          className="ws-cta"
          disabled={t.busy || !plan?.content || !!plan.missing.length}
          onClick={() => void t.run(load)}
        >
          {t.busy
            ? progress || '读取中…'
            : current.body || current.media.length
              ? '导入并替换当前正文' + (kind === 'photo' ? '和配图' : '')
              : '导入到编辑器'}
        </button>
        <button disabled={t.busy} onClick={close}>
          取消
        </button>
      </div>
    </Panel>
  )
}
