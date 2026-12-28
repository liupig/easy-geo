import { RevisionDiff } from './Diff.tsx'
import { useState } from 'react'
import { FileText, FolderOpen } from 'lucide-react'
import { kinds, site, type Draft, type Platform } from '../../src/shared.ts'
import type { DocumentRow, Revision, Evidence } from '../../src/workspace/contracts.ts'
import { api } from './api.ts'
import { Panel, Photo, useData, useTask, state, when } from './ui.tsx'
import { Preview } from './Media.tsx'
type Open = (r: Revision) => void
export function SaveRevision({
  d,
  current,
  close,
  done,
}: {
  d: Draft
  current?: Revision
  close: () => void
  done: Open
}) {
  const [title, setTitle] = useState((d.title || d.body || '').slice(0, 80))
  const t = useTask()
  const save = (original?: Revision) =>
    t.run(async () => {
      const r = await api<Revision>(
        original ? 'documents/' + original.doc + '/revisions' : 'documents',
        'POST',
        {
          title: title || undefined,
          baseRevisionId: original?.id,
          locks: current?.locks ?? [],
          source: current?.source ?? '',
          content: d,
        },
      )
      done(r)
    })
  return (
    <Panel title="另存草稿" close={close}>
      {t.notice}
      <label>
        稿件名称
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="自动使用标题或正文"
        />
      </label>
      <div className="ws-row">
        {current && (
          <button className="ws-cta" disabled={t.busy} onClick={() => save(current)}>
            保存新版本
          </button>
        )}
        <button className={current ? '' : 'ws-cta'} disabled={t.busy} onClick={() => save()}>
          {current ? '另存为新稿件' : '保存为新草稿'}
        </button>
      </div>
    </Panel>
  )
}
function Versions({
  doc,
  open,
  receipt,
  reload,
}: {
  doc: DocumentRow
  open: Open
  receipt: (id: string) => void
  reload: () => Promise<void>
}) {
  const path = 'documents/' + doc.id
  const versions = useData<Revision[]>(path + '/revisions', []),
    works = useData<Evidence[]>(path + '/works', [])
  const [id, select] = useState(doc.head),
    revision = useData<Revision | null>('revisions/' + id, null)
  const [target, pick] = useState<Platform>()
  const t = useTask(),
    r = revision.data,
    content = r?.content,
    p = target || content?.platforms[0]
  const promote = (draft: Draft, source: string) =>
    t.run(async () => {
      if (!r) return
      const saved = await api<Revision>(path + '/revisions', 'POST', {
        baseRevisionId: doc.head,
        title: doc.title,
        content: draft,
        source,
        locks: r.locks,
      })
      await reload()
      open(saved)
    })
  return (
    <section className="ws-box ws-stack versions" aria-label="版本对比与恢复">
      <div className="ws-between">
        <h2>版本对比与恢复</h2>
        <small>{doc.title}</small>
      </div>
      {versions.error}
      {works.error}
      {revision.error}
      {t.notice}
      <select
        aria-label="稿件版本"
        value={id}
        disabled={t.busy}
        onChange={(e) => {
          select(e.target.value)
          pick(undefined)
        }}
      >
        {versions.data.map((v, i) => (
          <option key={v.id} value={v.id}>
            第 {versions.data.length - i} 版 · {when(v.created)}
          </option>
        ))}
      </select>
      {r && r.id === id && content && (
        <>
          {r.source && <small>{r.source}</small>}
          {r.locks.length > 0 && <small>原稿备注 · {r.locks.join('、')}</small>}
          <div className="ws-row">
            <button className="ws-cta" onClick={() => open(r)}>
              载入工作台
            </button>
            {id !== doc.head && !doc.archived && (
              <button disabled={t.busy} onClick={() => promote(content, '从历史版本 ' + id + ' 恢复')}>
                恢复为新版本
              </button>
            )}
            <button onClick={() => open({ ...r, doc: '', id: '' })}>复制为新稿</button>
          </div>
          {p && (
            <select
              aria-label="预览平台"
              value={p}
              disabled={t.busy}
              onChange={(e) => {
                pick(e.target.value as Platform)
              }}
            >
              {content.platforms.map((v) => (
                <option value={v} key={v}>
                  {site(v).name}
                </option>
              ))}
            </select>
          )}
          <RevisionDiff key={id} all={versions.data} to={r} />
          <div className={id !== doc.head ? 'version-pair' : ''}>
            {id !== doc.head && <LatestVersion id={doc.head} platform={p} />}
            <div className="version-copy">
              <strong>{id === doc.head ? '当前版本' : '所选历史版本'}</strong>
              <Preview d={content} platform={p} />
            </div>
          </div>
          {content.kind === 'photo' && content.media.length > 0 && (
            <div className="revision-photos">
              {content.media.map((m) => (
                <Photo key={m} id={m} />
              ))}
            </div>
          )}
          <h3>关联作品 · {works.data.length}</h3>
          {works.data.map((w) => (
            <button key={w.id} onClick={() => receipt(w.id)}>
              {site(w.platform).name} · {w.label} · {state(w.state)} · {w.revision?.slice(0, 8)}
            </button>
          ))}
        </>
      )}
    </section>
  )
}
function LatestVersion({ id, platform }: { id: string; platform?: Platform }) {
  const latest = useData<Revision | null>('revisions/' + id, null)
  const d = latest.data?.content
  return (
    <div className="version-copy">
      <strong>当前版本</strong>
      {latest.error}
      {d && (
        <Preview d={d} platform={platform && d.platforms.includes(platform) ? platform : undefined} />
      )}
    </div>
  )
}

export function Library({
  assets,
  open,
  receipt,
}: {
  open: Open
  receipt: (id: string) => void
  assets: () => void
}) {
  const docs = useData<DocumentRow[]>('documents', []),
    [search, filter] = useState(''),
    [archived, archive] = useState(false),
    [chosen, show] = useState<string>()
  const t = useTask()
  const list = docs.data.filter(
    (d) => !!d.archived === archived && d.title.toLowerCase().includes(search.toLowerCase()),
  )
  const doc = list.find((item) => item.id === chosen) ?? list[0]
  return (
    <div className="ws ws-stack library">
      {t.notice}
      {docs.error}
      <div className="ws-between library-tools">
        <div className="ws-row">
          <strong>草稿 ({list.length})</strong>
          <button onClick={assets}>已上传文件</button>
        </div>
        <div className="ws-row">
          <input
            type="search"
            aria-label="搜索稿件"
            placeholder="搜索稿件名称"
            value={search}
            onChange={(e) => filter(e.target.value)}
          />
          <label className="ws-check">
            <input type="checkbox" checked={archived} onChange={(e) => archive(e.target.checked)} />
            已归档
          </label>
        </div>
      </div>
      {!list.length && (
        <div className="ws-box ws-empty">
          <FolderOpen size={32} />
          <h2>{docs.data.length ? '无匹配稿件' : '暂无稿件'}</h2>
        </div>
      )}
      <div className="library-layout">
        <div className="ws-stack library-list">
          {list.map((d) => (
            <div
              className={'ws-box ws-stack manuscript' + (doc?.id === d.id ? ' active' : '')}
              key={d.id}
            >
              <div className="ws-between">
                <span className="ws-pill">
                  <FileText size={14} />
                  {kinds[d.kind]}
                </span>
                <small>{d.count} 个版本</small>
              </div>
              <h2>
                <button className="doc-link" onClick={() => show(d.id)}>
                  {d.title}
                </button>
              </h2>
              <small>更新于 {when(d.updated)}</small>
              <div className="ws-between">
                <button
                  onClick={() => {
                    show(d.id)
                    if (window.innerWidth < 900)
                      requestAnimationFrame(() =>
                        document.querySelector('.versions')?.scrollIntoView({ block: 'start' }),
                      )
                  }}
                >
                  查看版本与作品
                </button>
                <button
                  disabled={t.busy}
                  onClick={() =>
                    t.run(async () => {
                      await api('documents/' + d.id + '/archive', 'POST', { archived: !d.archived })
                      await docs.reload()
                    })
                  }
                >
                  {archived ? '取消归档' : '归档'}
                </button>
              </div>
            </div>
          ))}
        </div>
        {doc && (
          <Versions
            doc={doc}
            key={doc.id + doc.head}
            open={open}
            receipt={receipt}
            reload={docs.reload}
          />
        )}
      </div>
    </div>
  )
}
