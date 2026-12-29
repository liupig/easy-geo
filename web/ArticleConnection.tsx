import { useEffect, useRef, useState } from 'react'
import { X, LoaderCircle } from 'lucide-react'
import { site, type Platform } from '../src/shared.ts'

const details: Partial<Record<Platform, [string, string, string]>> = {
  devto: [
    'https://dev.to/settings/extensions',
    'DEV API Key',
    '在 DEV 设置的 API Keys 区域生成密钥。AI 辅助文章需披露，禁止推广。',
  ],
  github: [
    'https://github.com/settings/personal-access-tokens',
    'Fine-grained token',
    '只在指定仓库分支的 docs/articles/ 新增 .md 文件。同名文件不会覆盖。令牌需有 Contents 读写权限。',
  ],
  qiita: [
    'https://qiita.com/settings/tokens/new',
    '个人访问令牌',
    '选择 read_qiita 和 write_qiita 权限。发布的文章将公开。',
  ],
  wordpress: [
    'https://developer.wordpress.org/rest-api/using-the-rest-api/authentication/',
    '应用程序密码',
    '在自建站的个人资料页生成应用程序密码。请勿使用登录密码。',
  ],
}
export type ArticleAccess = {
  target?: string
  branch?: string
  user?: string
  token?: string
  cli?: boolean
}
export function ArticleConnection({
  id,
  connect,
  close,
}: {
  id: Platform
  connect: (input: ArticleAccess) => Promise<void>
  close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false),
    [err, setErr] = useState(''),
    [useCLI, choose] = useState(true)
  const [link, key, hint] = details[id]!
  const gh = id === 'github',
    wp = id === 'wordpress',
    cli = gh && useCLI
  useEffect(() => {
    const node = ref.current!
    node.showModal()
    return () => node.close()
  }, [])
  async function submit(form: HTMLFormElement) {
    if (busy) return
    setBusy(true)
    setErr('')
    const data = new FormData(form)
    const read = (k: string) => String(data.get(k) ?? '').trim() || undefined
    try {
      await connect({
        target: read('target'),
        user: read('user'),
        branch: read('branch'),
        ...(cli ? { cli: true } : { token: read('token') }),
      })
      close()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <dialog
      ref={ref}
      className="buffer-dialog"
      aria-labelledby="article-access-title"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <form
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault()
          void submit(e.currentTarget)
        }}
      >
        <div className="section-title">
          <h2 id="article-access-title">连接 {site(id).name}</h2>
          <button type="button" aria-label="取消连接" disabled={busy} onClick={close}>
            <X size={18} />
          </button>
        </div>
        <p>
          {hint}{' '}
          <a href={link} target="_blank" rel="noreferrer">
            授权说明 ↗
          </a>
        </p>
        {gh && (
          <label>
            授权方式
            <select value={cli ? 'cli' : 'token'} onChange={(e) => choose(e.target.value === 'cli')}>
              <option value="cli">使用本机已登录的 GitHub CLI</option>
              <option value="token">使用受限令牌</option>
            </select>
          </label>
        )}
        {(wp || gh) && (
          <label>
            {wp ? '站点 HTTPS 地址' : '仓库 owner/repo'}
            <input
              required
              name="target"
              type={wp ? 'url' : 'text'}
              placeholder={wp ? 'https://blog.example.com' : 'owner/repo'}
            />
          </label>
        )}
        {gh && (
          <label>
            目标分支
            <input name="branch" placeholder="留空时绑定当前默认分支" />
          </label>
        )}
        {wp && (
          <label>
            站点用户名
            <input required name="user" />
          </label>
        )}
        {!cli && (
          <label>
            {key}
            <input required type="password" autoComplete="new-password" name="token" />
          </label>
        )}
        <small>
          {cli
            ? '按当前身份核对仓库与分支，切换账号后需重新连接。'
            : '授权信息在本机加密保存，连接时仅核对账号。'}
        </small>
        {err && <p role="alert">{err}</p>}
        <button type="submit" disabled={busy} className="primary">
          {busy && <LoaderCircle className="spin" size={16} />}验证并连接
        </button>
      </form>
    </dialog>
  )
}
