import { useState } from 'react'
import { Check, Send } from 'lucide-react'
import {
  blank,
  issues,
  kinds,
  modeFor,
  site,
  specFor,
  supports,
  type Account,
  type Draft,
  type Media,
  type Platform,
} from '../../src/shared.ts'
import { Writer } from '../Writer.tsx'
import { api } from './api.ts'
import { approve } from './Flow.tsx'
import { Preview } from './Media.tsx'
import { selectedDraft } from './targets.ts'
import { Poster } from './Uploads.tsx'
import { Panel, Photo, useData, useTask } from './ui.tsx'

type Props = {
  media: Media[]
  accounts: Account[]
  allowStudio: boolean
  close: () => void
  done: () => void
}
type CheckResult = { errors: string[]; duplicates: { platform: Platform }[]; snapshot?: string }
type Reviewed = { draft: Draft; snapshot: string; key: string }

function prepare(media: Media[]) {
  const drafts: Draft[] = []
  let photos: Draft | undefined
  for (const item of media) {
    if (item.kind === 'photo' && photos && photos.media.length < 9) {
      photos.media.push(item.id)
      continue
    }
    const draft = blank(item.kind)
    draft.title = Array.from(item.name.replace(/\.[^.]+$/, ''))
      .slice(0, 100)
      .join('')
    draft.media = [item.id]
    drafts.push(draft)
    if (item.kind === 'photo') photos = draft
  }
  return drafts
}

function Attachments({ draft, expanded }: { draft: Draft; expanded: boolean }) {
  const [visible, show] = useState(expanded)
  return (
    <>
      {!expanded && (
        <button aria-expanded={visible} onClick={() => show(!visible)}>
          {visible ? '收起素材预览' : '查看素材预览'}
        </button>
      )}
      {visible &&
        (draft.kind === 'video' ? (
          <div className="bd-poster">
            <Poster id={draft.media[0]} />
          </div>
        ) : (
          <div className="ws-row bd-images">
            {draft.media.map((id) => (
              <Photo key={id} id={id} />
            ))}
          </div>
        ))}
    </>
  )
}

export function BaiduDistribution({ media, accounts, allowStudio, close, done }: Props) {
  const [drafts, setDrafts] = useState(() => prepare(media))
  const [editing, edit] = useState<Draft>()
  const [review, setReview] = useState<Reviewed[]>()
  const [sent, setSent] = useState(0)
  const task = useTask()
  const assets = useData<Media[]>('assets', [])
  const images = assets.data.filter((m) => m.kind === 'photo')
  const files = (d: Draft) => media.filter((m) => d.media.includes(m.id))
  const count = drafts.reduce((n, d) => n + d.platforms.length, 0)
  const pending = drafts.some((d) => !d.platforms.length)
  function change(d: Draft, patch: Partial<Draft>) {
    setDrafts((all) => all.map((item) => (item === d ? { ...d, ...patch } : item)))
  }
  function targets(kind: Media['kind'], platforms: Platform[]) {
    const youtube = accounts.find((a) => a.id === 'youtube')
    setDrafts((all) =>
      all.map((d) => {
        if (d.kind !== kind) return d
        const next = selectedDraft(d, platforms)
        if (
          platforms.includes('youtube') &&
          !d.platforms.includes('youtube') &&
          (kind === 'photo' || youtube?.state !== 'connected')
        ) {
          next.youtubeWeb = youtube?.youtubeWeb
          if (kind === 'video') next.youtubeType ??= '普通视频'
        }
        return next
      }),
    )
  }
  function check() {
    void task.run(async () => {
      const checked: Reviewed[] = []
      for (const draft of drafts) {
        const result = await api<CheckResult>('check', 'POST', draft)
        if (!result.snapshot || result.errors.length)
          throw Error('「' + draft.title + '」' + result.errors.join('，'))
        if (result.duplicates.length)
          throw Error(
            '「' +
              draft.title +
              '」在' +
              result.duplicates.map((i) => site(i.platform).name).join('、') +
              '已有相同投稿，请先核实发布记录。',
          )
        checked.push({ draft, snapshot: result.snapshot, key: crypto.randomUUID() })
      }
      setReview(checked)
      window.scrollTo(0, 0)
    })
  }
  function send() {
    if (!review) return
    void task.run(async () => {
      // Keep each reviewed payload and key stable if a response is lost.
      for (const item of review) {
        await api('jobs', 'POST', item.draft, item.key, { 'X-Checked-Draft': item.snapshot })
        setSent((n) => n + 1)
        setReview((r) => r?.slice(1))
        setDrafts((all) => all.filter((d) => d !== item.draft))
      }
      done()
    })
  }
  async function leave() {
    if (task.busy) return
    if (await approve('退出本次分发？未提交的文案和平台选择将丢失，下载的文件仍在本机素材库。')) close()
  }
  return (
    <Panel title="网盘素材分发" close={() => void leave()}>
      <div className="bd-drive bd-distribution ws-stack">
        <div className="bd-target ws-stack">
          <h3>{review ? '预检通过，请核对后提交' : '选择发布平台'}</h3>
          <small>
            {review
              ? '确认后立即加入发布队列。请核对每篇的素材、文案和目标平台。'
              : '视频每条一篇，图片每 9 张一篇。按类型选择平台，预检后再确认发布。'}
          </small>
          <div className="bd-summary">
            <span>
              <b>{drafts.length}</b> 篇稿件
            </span>
            <span>
              <b>{count}</b> 个投递目标
            </span>
          </div>
          {!!sent && <b role="status">已有 {sent} 篇加入队列，以下是剩余稿件。</b>}
          {!review &&
            (['video', 'photo'] as const).map((kind) => {
              const current = drafts.find((d) => d.kind === kind)
              if (!current) return null
              const choices = accounts
                .filter(
                  (a) =>
                    supports(a.id, kind) &&
                    ((a.state === 'connected' && !(a.id === 'youtube' && kind === 'photo')) ||
                      (a.id === 'youtube' && allowStudio && a.youtubeWeb)),
                )
                .map((a) => a.id)
              const selected = current.platforms
              const studio = selected.includes('youtube')
                ? !!current.youtubeWeb
                : kind === 'photo' || accounts.find((a) => a.id === 'youtube')?.state !== 'connected'
              return (
                <div className="ws-row" role="group" aria-label={kinds[kind] + '发布平台'} key={kind}>
                  <b>{kinds[kind]}</b>
                  {!choices.length && <small>没有可用的默认账号，请先到「平台账号」登录。</small>}
                  {[...new Set([...choices, ...selected])].map((id) => (
                    <button
                      key={id}
                      disabled={task.busy}
                      aria-pressed={selected.includes(id)}
                      className={selected.includes(id) ? 'ws-selected' : ''}
                      onClick={() =>
                        targets(
                          kind,
                          selected.includes(id) ? selected.filter((p) => p !== id) : [...selected, id],
                        )
                      }
                    >
                      <img src={'/icons/' + site(id).icon} width="16" height="16" alt="" />
                      {site(id).name}
                      {id === 'youtube' && studio
                        ? ' · 网页填稿'
                        : site(id).provider === 'buffer'
                          ? ' · Buffer'
                          : ''}
                      {modeFor(id, kind) === 'draft' ? ' · 仅存草稿' : ''}
                      {selected.includes(id) && <Check size={14} />}
                    </button>
                  ))}
                  {!!choices.length && (
                    <button
                      disabled={task.busy}
                      onClick={() =>
                        targets(kind, choices.every((id) => selected.includes(id)) ? [] : choices)
                      }
                    >
                      {choices.every((id) => selected.includes(id)) ? '取消全选' : '全选已登录'}
                    </button>
                  )}
                </div>
              )
            })}
        </div>
        {drafts.map((d, i) => {
          const errors = d.platforms.length ? issues(d, accounts, [...media, ...images]) : []
          const titleLimit = Math.min(
            100,
            ...d.platforms
              .filter((id) => d.variants?.[id]?.title === undefined)
              .map((id) => specFor(id, d.kind).fields.find((f) => f.key === 'title')?.max ?? 100),
          )
          const titleChars = Array.from(d.title)
          const overLimit = titleChars.length > titleLimit
          const tagsFor = d.platforms
            .filter((id) => specFor(id, d.kind).fields.some((f) => f.key === 'tags' && f.required))
            .map((id) => site(id).name)
          const coverFor = d.platforms
            .filter((id) => specFor(id, d.kind).cover === 'required')
            .map((id) => site(id).name)
          return (
            <section className="ws-box ws-stack" key={d.media[0]} aria-label={'稿件 ' + (i + 1)}>
              <div className="ws-between">
                <b>
                  {i + 1} · {kinds[d.kind]} ·{' '}
                  {files(d)
                    .map((m) => m.name)
                    .join('、')}
                </b>
                {!review && drafts.length > 1 && (
                  <button
                    disabled={task.busy}
                    onClick={() => setDrafts(drafts.filter((item) => item !== d))}
                  >
                    移出本次分发
                  </button>
                )}
              </div>
              <Attachments draft={d} expanded={media.length <= 3} />
              {review ? (
                d.platforms.map((id) => (
                  <div key={id} className="bd-item">
                    <b>
                      {site(id).name} ·{' '}
                      {id === 'youtube' && d.youtubeWeb
                        ? '网页填稿，需在「待你确认」中核对'
                        : site(id).provider === 'buffer'
                          ? '通过 Buffer 投稿'
                          : '默认账号 · ' + (modeFor(id, d.kind) === 'draft' ? '存平台草稿' : '投稿')}
                    </b>
                    <Preview d={d} platform={id} />
                  </div>
                ))
              ) : (
                <>
                  <div className="ws-grid">
                    <div className="bd-title-field">
                      <div className="ws-between">
                        <label htmlFor={`bd-title-${i}`}>标题</label>
                        <div className="ws-row">
                          <small className={overLimit ? 'bd-required' : ''}>
                            {titleChars.length} / {titleLimit} 字
                          </small>
                          {overLimit && (
                            <button
                              disabled={task.busy}
                              onClick={() =>
                                change(d, { title: titleChars.slice(0, titleLimit).join('').trimEnd() })
                              }
                            >
                              保留前 {titleLimit} 字
                            </button>
                          )}
                        </div>
                      </div>
                      <input
                        id={`bd-title-${i}`}
                        aria-invalid={overLimit}
                        disabled={task.busy}
                        value={d.title}
                        onChange={(e) => change(d, { title: e.target.value })}
                      />
                    </div>
                    <label>
                      话题或标签
                      {tagsFor.length > 0 && (
                        <small className="bd-required">{tagsFor.join('、')}必填</small>
                      )}
                      <input
                        aria-label="话题或标签"
                        disabled={task.busy}
                        placeholder="多个标签用逗号隔开"
                        defaultValue={d.tags.join('，')}
                        onChange={(e) =>
                          change(d, {
                            tags: e.target.value
                              .split(/[,，]/)
                              .map((s) => s.trim().replace(/^#/, ''))
                              .filter(Boolean),
                          })
                        }
                      />
                    </label>
                  </div>
                  <label>
                    {d.kind === 'video' ? '作品描述' : '正文'}
                    <textarea
                      disabled={task.busy}
                      value={d.body}
                      onChange={(e) => change(d, { body: e.target.value })}
                    />
                  </label>
                  {coverFor.length > 0 && (
                    <label>
                      横版封面
                      <small className="bd-required">
                        {coverFor.join('、')}必填，可直接选择本次下载的图片。
                      </small>
                      {assets.error}
                      <select
                        aria-label="横版封面"
                        disabled={task.busy}
                        value={d.cover ?? ''}
                        onChange={(e) => change(d, { cover: e.target.value || undefined })}
                      >
                        <option value="">从本机素材库选择图片</option>
                        {images.map((image) => (
                          <option key={image.id} value={image.id}>
                            {image.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <div className="ws-between">
                    <small className={errors.length ? 'bd-required' : ''}>
                      {errors.join(' · ') ||
                        (d.platforms.length
                          ? '已通过本地校验'
                          : '请在上方选择' + kinds[d.kind] + '发布平台')}
                    </small>
                    <button disabled={!d.platforms.length || task.busy} onClick={() => edit(d)}>
                      分平台设置
                    </button>
                  </div>
                </>
              )}
            </section>
          )
        })}
        {task.notice}
        <div className="ws-row bd-actions">
          {review ? (
            <>
              <button disabled={task.busy} onClick={() => setReview(undefined)}>
                返回调整
              </button>
              <button className="ws-cta" disabled={task.busy} onClick={send}>
                <Send size={16} />
                确认提交到 {count} 个目标
              </button>
            </>
          ) : (
            <button className="ws-cta" disabled={task.busy || pending} onClick={check}>
              预检并核对（{count}）
            </button>
          )}
        </div>
      </div>
      {editing && (
        <Writer
          initial={editing}
          accounts={accounts}
          media={[...media, ...images]}
          close={() => edit(undefined)}
          apply={(draft) => {
            change(editing, draft)
            edit(undefined)
          }}
        />
      )}
    </Panel>
  )
}
