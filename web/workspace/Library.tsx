import { approve } from './Flow.tsx'
import { CopyChecks } from './CopyChecks.tsx'
import { RevisionDiff } from './Diff.tsx'
import { useState } from 'react'
import { FileText, FolderOpen, Plus } from 'lucide-react'
import { kinds, site, resolved, type Draft, type Platform } from '../../src/shared.ts'
import type { DocumentRow, Revision, Topic, Evidence } from '../../src/workspace/contracts.ts'
import { api } from './api.ts'
import { Panel, Photo, useData, useTask, state, when } from './ui.tsx'
import { Preview } from './Media.tsx'
type Open = (r: Revision) => void
function TopicPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const topics = useData<Topic[]>('topics', []),
    t = useTask()
  const [creating, show] = useState(false),
    [name, set] = useState(''),
    [notes, describe] = useState('')
  return (
    <>
      {topics.error}
      {t.notice}
      <div className="ws-row">
        <select aria-label="选题" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">全部选题 / 未归类</option>
          {topics.data.map((q) => (
            <option key={q.id} value={q.id}>
              {q.name}
            </option>
          ))}
        </select>
        <button onClick={() => show(!creating)}>
          <Plus size={15} />
          新建选题
        </button>
      </div>
      {creating ? (
        <div className="ws-box ws-stack">
          <input placeholder="选题名称" value={name} onChange={(e) => set(e.target.value)} />
          <textarea
            placeholder="目标问题、参考链接或写作计划"
            value={notes}
            onChange={(e) => describe(e.target.value)}
          />
          <button
            disabled={!name.trim() || t.busy}
            onClick={() =>
              t.run(async () => {
                const created = await api<Topic>('topics', 'POST', { name, notes })
                await topics.reload()
                onChange(created.id)
                show(false)
                set('')
                describe('')
              })
            }
          >
            保存选题
          </button>
        </div>
      ) : (
        <small>{topics.data.find((q) => q.id === value)?.notes}</small>
      )}
    </>
  )
}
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
  const [title, setTitle] = useState((d.title || d.body || '').slice(0, 80)),
    [topic, choose] = useState(''),
    [changed, mark] = useState(false)
  const [locks, protect] = useState(current?.locks.join('\n') || ''),
    [source, cite] = useState(current?.source ?? '')
  const t = useTask()
  const save = (original?: Revision) =>
    t.run(async () => {
      const r = await api<Revision>(
        original ? 'documents/' + original.doc + '/revisions' : 'documents',
        'POST',
        {
          title: title || undefined,
          topic: changed ? topic || null : undefined,
          baseRevisionId: original?.id,
          locks: locks
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          source,
          content: d,
        },
      )
      done(r)
    })
  return (
    <Panel title="保存到内容库" close={close}>
      {t.notice}
      <label>
        稿件名称
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="自动使用标题或正文"
        />
      </label>
      <TopicPicker
        value={topic}
        onChange={(x) => {
          mark(true)
          choose(x)
        }}
      />
      <label>
        事实锁定 · 每行一条
        <textarea value={locks} onChange={(e) => protect(e.target.value)} />
      </label>
      <label>
        参考资料与修订说明
        <textarea value={source} onChange={(e) => cite(e.target.value)} />
      </label>
      <div className="ws-row">
        {current && (
          <button className="ws-cta" disabled={t.busy} onClick={() => save(current)}>
            保存新版本
          </button>
        )}
        <button className={current ? '' : 'ws-cta'} disabled={t.busy} onClick={() => save()}>
          {current ? '另存为新稿件' : '创建稿件'}
        </button>
      </div>
    </Panel>
  )
}
type Suggestion = {
  draft: Draft
  checks: string[]
  errors: string[]
  changes: Record<string, unknown>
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
  const [instruction, write] = useState(''),
    [para, block] = useState(''),
    [target, pick] = useState<Platform>(),
    [idea, propose] = useState<Suggestion>()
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
          propose(undefined)
          block('')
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
          <small>
            {r.source || '无修订说明'} · {r.locks.length ? '已锁定 ' + r.locks.join('、') : '未锁定事实'}
          </small>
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
                propose(undefined)
                pick(e.target.value as Platform)
                block('')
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
          {id === doc.head && !doc.archived && p && (
            <details>
              <summary>AI 改稿与差异确认</summary>
              <div className="ws-stack">
                <div className="ws-row">
                  <input
                    placeholder="改稿要求"
                    value={instruction}
                    onChange={(e) => write(e.target.value)}
                  />
                  <input
                    type="number"
                    min="1"
                    placeholder="段落序号，留空改全文"
                    value={para}
                    onChange={(e) => block(e.target.value)}
                  />
                </div>
                <small>修订范围 · {site(p).name}</small>
                <button
                  disabled={t.busy}
                  onClick={() =>
                    t.run(async () => {
                      propose(undefined)
                      propose(
                        await api<Suggestion>('revisions/' + id + '/suggest', 'POST', {
                          platform: p,
                          instruction,
                          paragraph: para ? Number(para) - 1 : undefined,
                        }),
                      )
                    })
                  }
                >
                  生成候选稿
                </button>
                {idea && (
                  <>
                    <CopyChecks items={idea.checks} />
                    {Object.entries(idea.changes).map(([key, value]) => (
                      <div key={key}>
                        <b>{key}</b>
                        <div className="ws-grid">
                          <pre>原文 · {String(resolved(content, p)[key as keyof Draft] ?? '')}</pre>
                          <pre>候选 · {String(value)}</pre>
                        </div>
                      </div>
                    ))}
                    <p>{idea.errors.join('，')}</p>
                    <button
                      className="ws-cta"
                      disabled={t.busy}
                      onClick={async () => {
                        if (!idea.checks.length || (await approve('已核对候选稿中的新增数字和链接？')))
                          void promote(idea.draft, 'AI 修订 · ' + instruction)
                      }}
                    >
                      采纳并保存新版本
                    </button>
                  </>
                )}
              </div>
            </details>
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
    [topic, choose] = useState(''),
    [search, filter] = useState(''),
    [archived, archive] = useState(false),
    [chosen, show] = useState<string>(),
    [topicsOpen, setTopicsOpen] = useState(false)
  const t = useTask()
  const list = docs.data.filter(
    (d) =>
      !!d.archived === archived &&
      (!topic || d.topic === topic) &&
      d.title.toLowerCase().includes(search.toLowerCase()),
  )
  const doc = list.find((item) => item.id === chosen) ?? list[0]
  return (
    <div className="ws ws-stack library">
      {t.notice}
      {docs.error}
      <div className="ws-between library-tools">
        <div className="ws-row">
          <button
            className={!topicsOpen ? 'ws-selected' : ''}
            onClick={() => {
              setTopicsOpen(false)
              choose('')
            }}
          >
            稿件 ({list.length})
          </button>
          <button className={topicsOpen ? 'ws-selected' : ''} onClick={() => setTopicsOpen(true)}>
            选题池
          </button>
          <button onClick={assets}>素材与排版</button>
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
      {topicsOpen && (
        <div className="ws-box ws-stack">
          <TopicPicker value={topic} onChange={choose} />
        </div>
      )}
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
