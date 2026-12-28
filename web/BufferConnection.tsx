import { useEffect, useRef, useState } from 'react'
import { LoaderCircle, X } from 'lucide-react'
import type { BufferChoice } from '../src/buffer.ts'
import { site, type Platform } from '../src/shared.ts'

type Props = {
  id: Platform
  list: (token: string) => Promise<{ channels: BufferChoice[] }>
  connect: (token: string, choice: BufferChoice) => Promise<void>
  close: () => void
}
export function BufferConnection({ id, list, connect, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [token, setToken] = useState('')
  const [choices, setChoices] = useState<BufferChoice[]>([])
  const [chosen, choose] = useState('')
  const [busy, working] = useState(false)
  const [error, showError] = useState('')
  const p = site(id)
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  async function submit() {
    if (busy || !token.trim()) return
    working(true)
    showError('')
    try {
      if (choices.length) {
        if (!chosen) return
        await connect(token.trim(), choices[Number(chosen)])
        close()
      } else {
        const { channels } = await list(token.trim())
        if (!channels.length)
          showError('未找到可用渠道。请先在 Buffer 连接目标账号，确认它支持自动发布，且没有被锁定。')
        setChoices(channels)
      }
    } catch (e) {
      showError((e as Error).message)
    } finally {
      working(false)
    }
  }
  return (
    <dialog
      ref={dialog}
      className="buffer-dialog"
      aria-labelledby="buffer-heading"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div className="section-title">
          <h2 id="buffer-heading">连接 {p.name}</h2>
          <button type="button" aria-label="取消连接" disabled={busy} onClick={close}>
            <X size={19} />
          </button>
        </div>
        <p>
          <a href="https://publish.buffer.com/settings/api" target="_blank" rel="noreferrer">
            Buffer API 设置
          </a>
        </p>
        <label>
          Buffer API 密钥
          <input
            value={token}
            type="password"
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
            required
            onChange={(e) => {
              setToken(e.target.value)
              setChoices([])
              choose('')
              showError('')
            }}
          />
        </label>
        {choices.length > 0 && (
          <label>
            {id === 'pinterest' ? '账号与画板' : '选择渠道'}
            <select required value={chosen} disabled={busy} onChange={(e) => choose(e.target.value)}>
              <option value="">请选择目标账号</option>
              {choices.map((c, i) => (
                <option key={i} value={i}>
                  {c.label} · {c.channelId.slice(-6)}
                </option>
              ))}
            </select>
          </label>
        )}
        <small>密钥在本机加密保存。发布时文案和素材将上传至 Buffer。</small>
        {error && <p role="alert">{error}</p>}
        <button
          type="submit"
          className="primary"
          disabled={busy || !token.trim() || (!!choices.length && !chosen)}
        >
          {busy && <LoaderCircle size={16} className="spin" />}
          {choices.length ? '确认连接' : '读取渠道'}
        </button>
      </form>
    </dialog>
  )
}
