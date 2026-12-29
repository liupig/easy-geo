import { useEffect, useRef, useState } from 'react'
import { Copy, ExternalLink, ShieldCheck } from 'lucide-react'
import { DriveArtwork } from './DriveArtwork.tsx'
import { api } from './api.ts'
import { approve } from './Flow.tsx'
import { useData, useTask, when } from './ui.tsx'

type Directory = {
  connected: boolean
  configured: boolean
  saved: boolean
  pending: boolean
  exchanging?: boolean
  attemptId?: string
  pendingUntil?: number
  temporaryClient?: boolean
  redirect: string
  id?: string
  paths?: string[]
  scope?: string
  expiresAt?: number
  error?: string
}

export function useDirectory(revision = 0) {
  const status = useData<Directory | null>('baidu/oauth', null, 0, revision)
  useEffect(() => {
    if (!status.data?.pending) return
    const id = setInterval(status.reload, 2000)
    return () => clearInterval(id)
  }, [status.data?.pending])
  return status
}

export function BaiduOAuth({
  directory,
  busy,
  reset,
  manage,
}: {
  directory: ReturnType<typeof useDirectory>
  busy: boolean
  reset: () => void
  manage: boolean
}) {
  const { data, reload } = directory
  const task = useTask()
  const appKey = useRef<HTMLInputElement>(null)
  const secret = useRef<HTMLInputElement>(null)
  const [link, setLink] = useState<{ url: string; attemptId?: string }>()
  const [copied, setCopied] = useState(false)
  const [edit, setEdit] = useState(false)
  const [managing, setManaging] = useState(manage)
  useEffect(() => {
    if (!data?.pending) setLink(undefined)
  }, [data?.pending])
  if (!data)
    return directory.error ? (
      <p role="alert">当前服务不支持目录授权，请重启新版 Easy GEO。其他网盘入口仍可使用。</p>
    ) : (
      <p>正在检查目录授权…</p>
    )
  const setup = !data.configured || edit
  const disabled = busy || task.busy
  const url = link && link.attemptId === data.attemptId ? link.url : undefined
  const callbackSettings = (
    <>
      <p>复制下方完整地址，打开百度应用的「应用详情 → 安全设置」，添加到「OAuth 授权回调地址」。</p>
      <div className="ws-row bd-callback">
        <code>{data.redirect}</code>
        <button
          disabled={disabled}
          onClick={() =>
            void task.run(async () => {
              await navigator.clipboard.writeText(data.redirect)
              setCopied(true)
            })
          }
        >
          <Copy size={14} />
          {copied ? '已复制' : '复制回调地址'}
        </button>
      </div>
      <div className="ws-between bd-console">
        <small>保留已有地址，用英文逗号分隔。末尾不加斜杠，修改后可能需要一小时生效。</small>
        <a href="https://pan.baidu.com/union/console/applist" target="_blank" rel="noreferrer">
          打开百度应用控制台 ↗
        </a>
      </div>
    </>
  )
  function login(resume = false) {
    void task.run(async () => {
      const client =
        !resume && setup
          ? { appKey: appKey.current?.value.trim(), secretKey: secret.current?.value.trim() }
          : undefined
      if (client && (!client.appKey || !client.secretKey))
        throw Error('请填写应用的 AppKey 和 SecretKey。')
      if (secret.current) secret.current.value = ''
      const result = await api<{ url: string; attemptId?: string }>('baidu/oauth', 'POST', {
        confirm: true,
        client,
        resume: resume || !client,
      })
      setLink(result)
      setEdit(false)
      setManaging(false)
      reset()
      window.open(result.url, '_blank', 'noopener,noreferrer')
      await reload()
    })
  }
  function disconnect() {
    void task.run(async () => {
      if (!(await approve('清除本机保存的目录授权和应用凭证？网盘文件、bdpan 和手动令牌均会保留。')))
        return
      await api('baidu/oauth', 'DELETE')
      reset()
      setLink(undefined)
      setEdit(false)
      await reload()
    })
  }
  return (
    <div className={'ws-stack bd-oauth' + (data.connected ? '' : ' bd-onboarding')}>
      <div className="ws-between bd-oauth-intro">
        {!data.connected && <DriveArtwork />}
        <div className="bd-oauth-title">
          <h3>
            {data.connected
              ? data.paths?.includes('/')
                ? '已授权全盘'
                : '已授权 ' + data.paths?.length + ' 个目录'
              : data.pending
                ? '等待百度确认授权'
                : '选择要使用的网盘文件夹'}
          </h3>
          {!data.connected && (
            <p>
              {data.pending
                ? '在百度页面登录并确认目录，完成后这里会自动显示文件。'
                : '登录时可以只选素材文件夹，也可以授权全盘。之后就能直接选取视频和图片。'}
            </p>
          )}
        </div>
        {data.connected && !data.pending && (
          <button
            disabled={disabled}
            aria-expanded={managing}
            onClick={() => {
              setManaging(!managing)
              setEdit(false)
            }}
          >
            {managing ? '收起授权设置' : '查看或更改授权'}
          </button>
        )}
      </div>
      {data.error && (
        <div role="alert" className="ws-alert">
          {data.error}
        </div>
      )}
      {data.connected && managing && (
        <div className="ws-stack bd-scope-card">
          <b>可访问的文件夹</b>
          <div className="bd-paths">
            {data.paths?.includes('/')
              ? '整个网盘，包括新增目录'
              : data.paths?.map((path) => <code key={path}>{path}</code>)}
          </div>
          <small>已加密保存，将在 {when(data.expiresAt)} 前续期。上传和下载取决于应用权限。</small>
          {data.scope && <small>百度返回的权限 · {data.scope}</small>}
        </div>
      )}
      {data.pending ? (
        <div className="ws-stack bd-auth-wait">
          {!data.exchanging && (
            <small role="status">
              尚未收到百度回调。请在这台电脑上使用最新打开的百度页面。
              {data.pendingUntil && (
                <>
                  本次登录有效至{' '}
                  {new Date(data.pendingUntil).toLocaleTimeString('zh-CN', { hour12: false })}。
                </>
              )}
            </small>
          )}
          <div className="ws-row">
            {data.exchanging ? (
              <small role="status">正在保存授权…</small>
            ) : url ? (
              <a className="bd-resume" href={url} target="_blank" rel="noreferrer">
                继续百度授权 ↗
              </a>
            ) : (
              <button className="ws-cta" disabled={disabled} onClick={() => login(true)}>
                <ExternalLink size={15} />
                继续百度授权
              </button>
            )}
            <button disabled={disabled} onClick={reload}>
              检查授权状态
            </button>
            <button
              disabled={disabled}
              onClick={() =>
                void task.run(async () => {
                  await api('baidu/oauth/cancel', 'POST', { confirm: true })
                  setLink(undefined)
                  await reload()
                })
              }
            >
              取消本次登录
            </button>
          </div>
        </div>
      ) : (
        (!data.connected || managing || data.error) && (
          <>
            {setup && (
              <div className="ws-stack bd-setup">
                <h4>
                  <span>1</span>设置授权回调地址
                </h4>
                {callbackSettings}
                <h4>
                  <span>2</span>填写应用凭证
                </h4>
                <div className="ws-row bd-keys">
                  <label>
                    AppKey
                    <input ref={appKey} autoComplete="off" disabled={disabled} maxLength={512} />
                  </label>
                  <label>
                    SecretKey
                    <input
                      ref={secret}
                      type="password"
                      autoComplete="new-password"
                      disabled={disabled}
                      maxLength={512}
                    />
                  </label>
                </div>
                <small>请使用应用详情中的密钥，无需填写百度账号密码。</small>
              </div>
            )}
            <div className="ws-row">
              <button
                className={data.connected ? '' : 'ws-cta'}
                disabled={disabled}
                onClick={() => login()}
              >
                <ExternalLink size={15} />
                {data.connected ? '重新选择授权范围' : '登录百度并选择目录'}
              </button>
              {data.configured && (
                <button disabled={disabled} onClick={() => setEdit(!edit)}>
                  {edit ? '取消更换' : '更换应用'}
                </button>
              )}
              {(data.saved || data.temporaryClient) && (
                <button disabled={disabled} onClick={disconnect}>
                  {data.saved ? '断开目录授权' : '清除临时凭证'}
                </button>
              )}
            </div>
            {data.temporaryClient && <small>应用凭证已在本次服务中就绪，授权成功后才会加密保存。</small>}
            {!data.connected && !data.temporaryClient && (
              <small className="bd-safety">
                <ShieldCheck size={15} />
                授权后凭证在本机加密保存，自动续期，可随时断开。
              </small>
            )}
          </>
        )
      )}
      {!data.exchanging &&
        (!data.connected || data.pending || managing || data.error) &&
        (!setup || data.pending) && (
          <details
            className="bd-auth-help"
            key={data.pending ? 'pending' : data.error}
            open={data.pending || !!data.error}
          >
            <summary>确认后停在百度页面？检查回调地址（20030）</summary>
            <div className="bd-setup ws-stack">
              {callbackSettings}
              <small>回调地址生效后，从 Easy GEO 重新打开授权页。无需改选全盘或更换应用密钥。</small>
            </div>
          </details>
        )}
      {task.notice}
    </div>
  )
}
