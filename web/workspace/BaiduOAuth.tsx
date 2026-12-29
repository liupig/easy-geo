import { useEffect, useRef, useState } from 'react'
import { Copy, ExternalLink, ShieldCheck } from 'lucide-react'
import { api } from './api.ts'
import { approve } from './Flow.tsx'
import { useData, useTask, when } from './ui.tsx'

type Directory = {
  connected: boolean
  configured: boolean
  saved: boolean
  pending: boolean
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
  const [url, setUrl] = useState('')
  const [copied, setCopied] = useState(false)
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
  function login() {
    void task.run(async () => {
      const client = setup
        ? { appKey: appKey.current?.value.trim(), secretKey: secret.current?.value.trim() }
        : undefined
      if (client && (!client.appKey || !client.secretKey))
        throw Error('请填写应用的 AppKey 和 SecretKey。')
      if (secret.current) secret.current.value = ''
      const result = await api<{ url: string }>('baidu/oauth', 'POST', { confirm: true, client })
      setUrl(result.url)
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
      setUrl('')
      setEdit(false)
      await reload()
    })
  }
  return (
    <div className={'ws-stack bd-oauth' + (data.connected ? '' : ' bd-connect')}>
      <div className="ws-between">
        <div className="ws-row">
          <ShieldCheck size={19} />
          <h3>
            {data.connected
              ? data.paths?.includes('/')
                ? '已授权全盘'
                : '已授权 ' + data.paths?.length + ' 个目录'
              : '百度网盘目录授权'}
          </h3>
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
        <div className="ws-stack">
          <p>{data.paths?.includes('/') ? '整个网盘，包括新增目录' : data.paths?.join('、')}</p>
          <small>百度返回的操作权限为 {data.scope || '未提供'}。下载和上传还受应用接口权限限制。</small>
          <small>凭证已在本机加密保存，将在 {when(data.expiresAt)} 前自动续期。</small>
        </div>
      )}
      {data.pending ? (
        <div className="ws-row">
          <small>请在百度页面确认授权，完成后这里会自动更新。</small>
          {url && (
            <a href={url} target="_blank" rel="noreferrer">
              打开百度授权页 ↗
            </a>
          )}
          <button disabled={disabled} onClick={reload}>
            检查授权状态
          </button>
          <button
            disabled={disabled}
            onClick={() =>
              void task.run(async () => {
                await api('baidu/oauth/cancel', 'POST', { confirm: true })
                setUrl('')
                await reload()
              })
            }
          >
            取消本次登录
          </button>
        </div>
      ) : (
        (!data.connected || managing || data.error) && (
          <>
            {!data.connected && (
              <p>在百度登录后选择指定文件夹或全盘。凭证在本机加密保存，自动续期。仅在可信设备上授权。</p>
            )}
            {setup && (
              <>
                <p>
                  首次使用需在
                  <a href="https://pan.baidu.com/union/console/applist" target="_blank" rel="noreferrer">
                    百度网盘开放平台 ↗
                  </a>
                  创建应用，申请查看、下载及所需的写入权限。在应用「安全设置」中登记以下回调地址。
                </p>
                <div className="ws-row">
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
                <div className="ws-row">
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
                <small>填写应用密钥，请勿输入百度账号密码。仅在授权成功后保存。</small>
              </>
            )}
            <div className="ws-row">
              <button className={data.connected ? '' : 'ws-cta'} disabled={disabled} onClick={login}>
                <ExternalLink size={15} />
                {data.connected ? '重新选择授权范围' : '登录百度并选择目录'}
              </button>
              {data.configured && (
                <button disabled={disabled} onClick={() => setEdit(!edit)}>
                  {edit ? '取消更换' : '更换应用'}
                </button>
              )}
              {data.saved && (
                <button disabled={disabled} onClick={disconnect}>
                  断开目录授权
                </button>
              )}
            </div>
          </>
        )
      )}
      {task.notice}
    </div>
  )
}
