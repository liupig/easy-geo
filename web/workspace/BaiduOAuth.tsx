import { useEffect, useRef, useState } from 'react'
import { ExternalLink, ShieldCheck } from 'lucide-react'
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
  callbackMode?: string
  windowOpen?: boolean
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
  const [edit, setEdit] = useState(false)
  const [managing, setManaging] = useState(manage)
  if (!data)
    return directory.error ? (
      <p role="alert">当前服务不支持目录授权，请重启新版 Easy GEO。其他网盘入口仍可使用。</p>
    ) : (
      <p>正在检查目录授权…</p>
    )
  const setup = !data.configured || edit
  const disabled = busy || task.busy
  if (data.callbackMode !== 'baidu-default')
    return (
      <p role="alert">
        当前服务仍使用旧版百度回调，请重启新版 Easy GEO 后再登录。原有应用目录和分享链接仍可使用。
      </p>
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
      await api('baidu/oauth', 'POST', { confirm: true, client, resume, desktop: true })
      setEdit(false)
      setManaging(false)
      reset()
      await reload()
    })
  }
  function disconnect() {
    void task.run(async () => {
      if (!(await approve('清除本机保存的目录授权和应用凭证？网盘文件、bdpan 和手动令牌均会保留。')))
        return
      await api('baidu/oauth', 'DELETE')
      reset()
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
                ? '请在新打开的百度窗口里扫码、选择目录并确认。成功后，窗口会关闭，文件会自动显示。'
                : '使用百度默认回调，无需填写回调地址。在独立窗口里登录后，可以只授权需要的文件夹。'}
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
              {data.windowOpen ? '百度授权窗口已打开。' : '授权尚未完成，可从这里继续。'}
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
            ) : !data.windowOpen ? (
              <button className="ws-cta" disabled={disabled} onClick={() => login(true)}>
                <ExternalLink size={15} />
                继续百度授权
              </button>
            ) : null}
            <button disabled={disabled} onClick={reload}>
              检查授权状态
            </button>
            <button
              disabled={disabled}
              onClick={() =>
                void task.run(async () => {
                  await api('baidu/oauth/cancel', 'POST', { confirm: true })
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
                <h4>配置百度网盘应用</h4>
                <p>
                  使用未设置自定义回调地址的
                  <a href="https://pan.baidu.com/union/console/applist" target="_blank" rel="noreferrer">
                    百度网盘开放平台应用 ↗
                  </a>
                  ，只需填写以下两项。
                </p>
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
      {task.notice}
    </div>
  )
}
