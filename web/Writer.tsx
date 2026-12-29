import { Flow } from './workspace/Flow.tsx'
import { useState } from 'react'
import { ListChecks, X, RotateCcw, AlertCircle } from 'lucide-react'
import {
  issues,
  caption,
  lengthFor,
  kinds,
  resolved,
  site,
  specFor,
  toutiaoTitleLength,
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

export function Writer({ initial, platform, accounts, media, close, apply }: Props) {
  const [d, setDraft] = useState(initial)
  const [id, select] = useState(platform ?? initial.platforms[0])
  const [tags, setTags] = useState<Partial<Record<Platform, string>>>({})
  const [error, setError] = useState('')
  const spec = specFor(id, d.kind, !!d.youtubeWeb)
  const draft = resolved(d, id)
  const text = caption(spec, draft)
  const errors = issues(d, accounts, media)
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
    const count = Array.isArray(value)
      ? value.length
      : id === 'toutiao' && key === 'title' && d.kind === 'article'
        ? toutiaoTitleLength(str)
        : Array.from(str).length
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
    if (key === 'original' || key === 'biliDynamicRules')
      return (
        <label className="rights writer-wide" key={key}>
          <input
            type="checkbox"
            checked={!!draft[key]}
            onChange={(e) => setDraft({ ...d, [key]: e.target.checked })}
          />
          {f.formLabel ?? f.label}{' '}
          {key === 'original' ? (
            <span className="writer-confirm">{draft.original ? '已选原创' : '未选，不提交'}</span>
          ) : (
            <a href="https://t.bilibili.com/h5/dynamic/specification" target="_blank" rel="noreferrer">
              查看规范
            </a>
          )}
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
            placeholder={f.placeholder ?? (f.type === 'tags' ? '多个标签用逗号隔开' : '填写' + f.label)}
            value={str}
            onChange={(e) => edit(e.target.value)}
          />
        )}
        {f.hint && <small>{f.hint}</small>}
      </label>
    )
  }
  return (
    <Flow title="分平台设置" writer close={close}>
      <div className="writer-title">
        <ListChecks size={21} />
        <h2 id="writer-title">分平台设置</h2>
        <small>
          {kinds[d.kind]} · {d.platforms.length} 个平台
        </small>
        <button aria-label="放弃本次编辑" onClick={close}>
          <X size={20} />
        </button>
      </div>
      <div className="writer-body">
        <div className="writer-source">
          <strong>各平台单独设置</strong>
          <p>未修改的字段沿用共用内容。请按实际情况核对分类、标签和声明。</p>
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
            <button className="link" disabled={!d.variants?.[id]} onClick={reset}>
              <RotateCcw size={14} />
              恢复共用稿
            </button>
          </div>
          <fieldset key={id}>{spec.fields.map(field)}</fieldset>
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
        <button className="secondary" onClick={close}>
          取消
        </button>
        <button
          className="primary"

          onClick={() => apply(d)}
        >
          应用到工作台
        </button>
      </div>
    </Flow>
  )
}
