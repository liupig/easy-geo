import { useEffect, useRef, useState } from 'react'
import { Sparkles, LoaderCircle, X, RotateCcw, PencilLine, Check, AlertCircle } from 'lucide-react'
import {
  issues,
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
  accounts: Account[]
  media: Media[]
  generate: (draft: Draft, target?: Platform) => Promise<{ draft: Draft; model: string }>
  close: () => void
  apply: (draft: Draft) => void
}

export function setCategory(d: Draft, id: 'bilibili' | 'juejin', value: string) {
  const key = id === 'bilibili' ? 'biliCategory' : 'category'
  const variants = { ...d.variants }
  const overrides = { ...variants[id] }
  delete overrides[key]
  if (Object.keys(overrides).length) variants[id] = overrides
  else delete variants[id]
  return { ...d, [key]: value, variants }
}

export function Writer({ initial, accounts, media, generate, close, apply }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [d, setDraft] = useState(initial)
  const [id, select] = useState(initial.platforms[0])
  const [tags, setTags] = useState<Partial<Record<Platform, string>>>({})
  const [busy, setBusy] = useState(false)
  const [model, setModel] = useState('')
  const [error, setError] = useState('')
  const spec = specFor(id, d.kind)
  const draft = resolved(d, id)
  const errors = issues(d, accounts, media)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  async function write(target?: Platform) {
    setBusy(true)
    setError('')
    try {
      const result = await generate(d, target)
      setDraft(result.draft)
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
      if (key === 'biliDeclaration') {
        setDraft({ ...d, biliDeclaration: raw })
        return
      }
      if (key === 'biliCategory' || key === 'category') {
        setDraft(setCategory(d, key === 'category' ? 'juejin' : 'bilibili', raw))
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
            checked={d.original}
            onChange={(e) => setDraft({ ...d, original: e.target.checked })}
          />
          我确认本文为本人原创 <span className="writer-confirm">需本人确认</span>
        </label>
      )
    return (
      <label key={key} className={f.choices && key !== 'biliDeclaration' ? '' : 'writer-wide'}>
        <span className="writer-field">
          {f.label}
          {f.required && <b>*</b>}
          {f.owner === 'user' ? (
            <span className="writer-confirm">需本人确认</span>
          ) : f.max ? (
            <small className={count > f.max ? 'writer-err' : ''}>
              {count} / {f.max}
              {f.type === 'tags' ? ' 个' : ' 字'}
            </small>
          ) : (
            <small>{f.choices?.length} 项可选</small>
          )}
        </span>
        {f.choices ? (
          <select aria-label={f.label} onChange={(e) => edit(e.target.value)} value={str}>
            <option value="">
              {key === 'biliCover'
                ? '默认推荐帧'
                : key === 'biliCategory'
                  ? '使用平台推荐分区'
                  : '请选择' + f.label}
            </option>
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
            placeholder={'填写' + f.label + '或交给 AI'}
            value={str}
            onChange={(e) => edit(e.target.value)}
          />
        ) : (
          <input
            aria-label={f.label}
            placeholder={f.type === 'tags' ? '多个标签用逗号隔开' : '填写' + f.label + '或交给 AI'}
            value={str}
            onChange={(e) => edit(e.target.value)}
          />
        )}
      </label>
    )
  }
  return (
    <dialog
      className="writer"
      aria-labelledby="writer-title"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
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
              placeholder="写下作品信息、亮点、目标读者和语气。例如，介绍一支国风 MV，突出月下孤舟，保留作品名。"
            />
          </label>
          <small>本机模型会结合共用标题、正文和标签写稿。只读取文字，不分析附件。</small>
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
            <small role="status">首次载入模型可能需要几分钟</small>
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
          <p className="writer-guidance">{spec.style}</p>
          <fieldset disabled={busy} key={id}>
            {spec.fields.map(field)}
          </fieldset>
          {!!spec.unmanaged.length && (
            <div className="writer-manual">
              <strong>暂未自动填写</strong>
              <small>{spec.unmanaged.join('、')}</small>
            </div>
          )}
        </div>
      </div>
      <div className="writer-bottom">
        <small>应用后可继续编辑，不会自动发布。</small>
        <button className="secondary" disabled={busy} onClick={close}>
          取消
        </button>
        <button className="primary" disabled={busy} onClick={() => apply(d)}>
          应用到工作台
        </button>
      </div>
    </dialog>
  )
}
