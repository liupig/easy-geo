import { approve } from './workspace/Flow.tsx'
import { Flow } from './workspace/Flow.tsx'
import { useState } from 'react'
import { Sparkles, LoaderCircle, X, RotateCcw, PencilLine, Check, AlertCircle } from 'lucide-react'
import {
  issues,
  caption,
  lengthFor,
  kinds,
  resolved,
  site,
  specFor,
  type Draft,
  type Account,
  type Media,
  type Platform,
  type Field,
} from '../src/shared.ts'
import './writer.css'

type Props = {
  initial: Draft
  platform?: Platform
  accounts: Account[]
  media: Media[]
  generate: (draft: Draft, target?: Platform) => Promise<{ draft: Draft; model: string }>
  close: () => void
  apply: (draft: Draft) => void
}

export function setCategory(d: Draft, id: Platform, key: 'category' | 'biliCategory', value: string) {
  const variants = { ...d.variants }
  const overrides = { ...variants[id] }
  delete overrides[key]
  if (Object.keys(overrides).length) variants[id] = overrides
  else delete variants[id]
  return { ...d, [key]: value, variants }
}

import { CopyChecks } from './workspace/CopyChecks.tsx'
import { reviewCopy } from '../src/workspace/copy-check.ts'
export function Writer({ initial, platform, accounts, media, generate, close, apply }: Props) {
  const [d, setDraft] = useState(initial)
  const [id, select] = useState(platform ?? initial.platforms[0])
  const [tags, setTags] = useState<Partial<Record<Platform, string>>>({})
  const [busy, setBusy] = useState(false)
  const [model, setModel] = useState('')
  const [error, setError] = useState('')
  const spec = specFor(id, d.kind, !!d.youtubeWeb)
  const draft = resolved(d, id)
  const text = caption(spec, draft)
  const errors = issues(d, accounts, media)
  async function write(target?: Platform) {
    setBusy(true)
    setError('')
    try {
      const result = await generate(d, target)
      setDraft({ ...result.draft, brief: d.brief })
      setModel(result.model)
      setTags(target ? { ...tags, [target]: undefined } : {})
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  function reset() {
    const variants = { ...d.variants }
    delete variants[id]
    setDraft({ ...d, variants })
    setTags({ ...tags, [id]: undefined })
  }
  function field(f: Field) {
    const key = f.key
    const value = draft[key]
    const str = Array.isArray(value) ? (tags[id] ?? value.join('，')) : String(value ?? '')
    const count = Array.isArray(value) ? value.length : Array.from(str).length
    const edit = (raw: string) => {
      if (f.owner === 'user') {
        setDraft({ ...d, [key]: raw })
        return
      }
      if (key === 'biliCategory' || key === 'category') {
        setDraft(setCategory(d, id, key, raw))
        return
      }
      let next: string | number | string[] | undefined = raw
      if (f.type === 'tags') {
        setTags({ ...tags, [id]: raw })
        next = raw
          .split(/[,，]/)
          .map((t) => t.trim().replace(/^#/, ''))
          .filter(Boolean)
      }
      if (f.type === 'number') next = raw ? Number(raw) : undefined
      const overrides = { ...d.variants?.[id], [key]: next }
      setDraft({ ...d, variants: { ...d.variants, [id]: overrides } })
    }
    if (key === 'original')
      return (
        <label className="rights writer-wide" key={key}>
          <input
            type="checkbox"
            checked={draft.original}
            onChange={(e) => setDraft({ ...d, original: e.target.checked })}
          />
          {f.formLabel ?? f.label}{' '}
          <span className="writer-confirm">{draft.original ? '已选原创' : '未选，不提交'}</span>
        </label>
      )
    return (
      <label key={key} className={f.choices && f.owner !== 'user' ? '' : 'writer-wide'}>
        <span className="writer-field">
          {f.label}
          {f.required && <b>*</b>}
          {f.owner === 'user' ? (
            <span className="writer-confirm">
              {f.defaultValue === undefined
                ? '需本人确认'
                : str === f.defaultValue
                  ? '默认'
                  : '本篇设置'}
            </span>
          ) : f.max ? (
            <small className={count > f.max || (!!f.min && count < f.min) ? 'writer-err' : ''}>
              {f.min ? '至少 ' + f.min + ' 字 · ' : ''}
              {count} / {f.max}
              {f.type === 'tags' ? ' 个' : ' 字'}
            </small>
          ) : (
            <small>{f.choices?.length} 项可选</small>
          )}
        </span>
        {f.choices ? (
          <select aria-label={f.label} onChange={(e) => edit(e.target.value)} value={str}>
            {f.defaultValue === undefined && (
              <option value="">
                {key === 'biliCover'
                  ? '默认推荐帧'
                  : key === 'biliCategory'
                    ? '使用平台推荐分区'
                    : '请选择' + f.label}
              </option>
            )}
            {f.choices.map((c) => (
              <option key={c} value={c}>
                {key === 'biliCover' ? '第 ' + c + ' 张' : c}
              </option>
            ))}
          </select>
        ) : f.type === 'longtext' ? (
          <textarea
            aria-label={f.label}
            rows={d.kind === 'article' && key === 'body' ? 10 : 3}
            placeholder={'填写' + f.label}
            value={str}
            onChange={(e) => edit(e.target.value)}
          />
        ) : (
          <input
            aria-label={f.label}
            placeholder={f.type === 'tags' ? '多个标签用逗号隔开' : '填写' + f.label}
            value={str}
            onChange={(e) => edit(e.target.value)}
          />
        )}
      </label>
    )
  }
  return (
    <Flow
      title="AI 分平台写稿"
      writer
      close={() => {
        if (!busy) close()
      }}
    >
      <div className="writer-title">
        <Sparkles size={21} />
        <h2 id="writer-title">AI 分平台写稿</h2>
        <small>
          {kinds[d.kind]} · {d.platforms.length} 个平台
        </small>
        <button aria-label="放弃本次编辑" disabled={busy} onClick={close}>
          <X size={20} />
        </button>
      </div>
      <div className="writer-body">
        <div className="writer-source">
          <label>
            创作说明
            <textarea
              aria-label="创作说明"
              disabled={busy}
              value={d.brief ?? ''}
              maxLength={3500}
              onChange={(e) => setDraft({ ...d, brief: e.target.value })}
              placeholder="写作要求"
            />
          </label>
          {model && <CopyChecks items={reviewCopy(resolved(initial, id), draft)} />}
          <button className="primary" disabled={busy} onClick={() => write()}>
            {busy ? (
              <>
                <LoaderCircle size={17} className="spin" />
                正在本机生成…
              </>
            ) : (
              <>
                <Sparkles size={16} />
                生成全部文案
              </>
            )}
          </button>
          {busy ? (
            <small role="status">正在加载模型…</small>
          ) : (
            model && (
              <small className="writer-model" role="status">
                <Check size={14} />
                已生成 · {model}
              </small>
            )
          )}
          {error && (
            <p role="alert" className="writer-err">
              {error}
            </p>
          )}
          <div className="writer-checks">
            <strong>{errors.length ? '发布前还需处理' : '已通过本地校验'}</strong>
            {errors.map((e) => (
              <small key={e}>
                <AlertCircle size={14} />
                {e}
              </small>
            ))}
          </div>
        </div>
        <div className="writer-detail">
          <div className="writer-tabs">
            {d.platforms.map((p) => (
              <button key={p} aria-pressed={id === p} onClick={() => select(p)}>
                <img alt="" src={'/icons/' + site(p).icon} />
                {site(p).name}
                {d.variants?.[p] && <i />}
              </button>
            ))}
          </div>
          <div className="writer-actions">
            <strong>{d.variants?.[id] ? '独立文案' : '沿用共用稿'}</strong>
            <button className="link" disabled={busy || !d.variants?.[id]} onClick={reset}>
              <RotateCcw size={14} />
              恢复共用稿
            </button>
            <button className="link" disabled={busy} onClick={() => write(id)}>
              <PencilLine size={14} />
              仅重写当前平台
            </button>
          </div>
          <fieldset disabled={busy} key={id}>
            {spec.fields.map(field)}
          </fieldset>
          {spec.provider === 'buffer' && (
            <div className="relay-preview">
              <div className="section-title">
                <strong>
                  最终文案 · 约 {lengthFor(spec, text)} / {spec.textLimit}
                </strong>
                <button
                  className="link"
                  disabled={!text}
                  onClick={async (e) => {
                    const button = e.currentTarget
                    try {
                      await navigator.clipboard.writeText(text)
                      button.textContent = '已复制'
                      window.setTimeout(() => (button.textContent = '复制文案'), 1500)
                    } catch {
                      setError('复制失败，请手动选择预览文字')
                    }
                  }}
                >
                  复制文案
                </button>
              </div>
              <p>{text || '暂无文案'}</p>
            </div>
          )}
          {!!spec.unmanaged.length && (
            <div className="writer-manual">
              <strong>暂未自动填写</strong>
              <small>{spec.unmanaged.join('、')}</small>
            </div>
          )}
        </div>
      </div>
      <div className="writer-bottom">
        <button className="secondary" disabled={busy} onClick={close}>
          取消
        </button>
        <button
          className="primary"
          disabled={busy}
          onClick={async () => {
            const count = d.platforms.flatMap((p) =>
              reviewCopy(resolved(initial, p), resolved(d, p)),
            ).length
            if (
              !count ||
              (await approve('有 ' + count + ' 处数字或链接待核对。已确认各平台内容并应用？'))
            )
              apply(d)
          }}
        >
          应用到工作台
        </button>
      </div>
    </Flow>
  )
}
