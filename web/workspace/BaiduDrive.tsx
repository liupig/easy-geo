import { useEffect, useRef, useState } from 'react'
import {
  CheckSquare,
  Cloud,
  CloudDownload,
  CloudUpload,
  FileImage,
  FileVideo,
  Folder,
  FolderOpen,
  FolderPlus,
  Link2,
  RefreshCw,
  Send,
  ShieldCheck,
  Square,
  X,
} from 'lucide-react'
import type { Browse, Entry, Listing } from '../../src/baidu/files.ts'
import type { Kind, Media } from '../../src/shared.ts'
import { api } from './api.ts'
import { approve } from './Flow.tsx'
import { Panel, useData, useTask } from './ui.tsx'
import {
  BaiduFolders,
  browsePath,
  displayFolder,
  FolderAddress,
  folderInput,
  FolderTrail,
  newFolder,
  type Target,
} from './BaiduFolders.tsx'
import { uploadLocal, UploadProgress, type Progress } from './Uploads.tsx'
import { BaiduOAuth, useDirectory } from './BaiduOAuth.tsx'
import './baidu.css'

const backupMedia = (id: string, folder: string, target: Target, grantId?: string) =>
  api<{ name: string; action: string }>('baidu/upload', 'POST', {
    id,
    folder,
    target,
    grantId,
    confirm: true,
  })

// Serial backups run independently of the editor. A failed write stops the batch.
export function useBaiduBackup(kind: Kind) {
  const [destination, setDestination] = useState<{ folder: string; target: Target; grantId?: string }>()
  const { folder, target, grantId } = destination ?? { folder: '', target: 'drive' as const }
  const [enabled, setEnabled] = useState<Kind>()
  const [message, setMessage] = useState('')
  const generation = useRef(0)
  const current = generation.current
  const pending = useRef(Promise.resolve())
  function change(on: boolean) {
    generation.current++
    setEnabled(on ? kind : undefined)
    setMessage('')
  }
  function enqueue(item: Media) {
    if (enabled !== kind) return
    pending.current = pending.current.then(async () => {
      if (generation.current !== current) return
      setMessage('正在备份到百度网盘 · ' + item.name)
      try {
        const result = await backupMedia(item.id, folder, target, grantId)
        if (generation.current === current)
          setMessage('已备份到百度网盘 · ' + displayFolder(folder, target) + '/' + result.name)
      } catch (e) {
        if (generation.current !== current) return
        change(false)
        setMessage('本机素材已保留，自动备份已暂停。' + (e as Error).message)
      }
    })
  }
  return {
    folder,
    target,
    chosen: !!destination,
    grantId,
    choose(path: string, source: Target, id?: string) {
      if (path !== folder || target !== source || id !== grantId) change(false)
      setDestination({ folder: path, target: source, grantId: id })
    },
    disconnect() {
      change(false)
      setDestination(undefined)
    },
    active: enabled === kind,
    change,
    enqueue,
    message: !enabled || enabled === kind ? message : '',
  }
}

type Connection = {
  connected: boolean
  open: boolean
  downloadProgress?: boolean
  temporary?: boolean
  remembered?: boolean
  username?: string
  error?: string
}
type Props = {
  type: 'video' | 'photo' | 'library'
  initial?: Target | 'backup'
  limit: number
  maxBytes: number
  items: Media[]
  settings: ReturnType<typeof useBaiduBackup>
  canAuto: boolean
  close: () => void
  apply: (items: Media[]) => void
  distribute?: (items: Media[]) => void
}
const labels = {
  oauth: '目录授权',
  drive: '我的网盘',
  share: '分享链接',
  open: '其他授权目录',
  backup: '备份到网盘',
}
const icons = { oauth: ShieldCheck, drive: Cloud, share: Link2, open: Folder, backup: CloudUpload }
function size(n: number) {
  if (n < 1024) return n + ' B'
  const power = n >= 1024 ** 3 ? 3 : n >= 1024 ** 2 ? 2 : 1
  return Number((n / 1024 ** power).toFixed(1)) + ' ' + ['B', 'KB', 'MB', 'GB'][power]
}

function DownloadProgress({ id, total }: { id: string; total: number }) {
  const { data } = useData<{ bytes: number | null }>('baidu/progress/' + id, { bytes: null }, 1800)
  const bytes = data.bytes
  const percent = bytes === null ? undefined : Math.floor((bytes / total) * 100)
  return (
    <span className="bd-meter">
      <progress aria-label="网盘下载进度" max={100} value={percent} />
      {bytes === null
        ? '准备下载'
        : bytes >= total
          ? '正在校验文件'
          : size(bytes) + ' / ' + size(total) + ' · ' + percent + '%'}
    </span>
  )
}

function useBaiduConnection(onDisconnect: () => void, revision = 0) {
  const account = useData<Connection | null>('baidu', null, 0, revision)
  const task = useTask()
  const [auth, setAuth] = useState('')
  function login() {
    void task.run(async () => {
      if (
        !auth &&
        !(await approve(
          '仅在可信设备授权。百度网盘授权可用于读取、上传和转存文件。请备份重要资料，勿分享授权链接或凭据，公共设备使用后请断开连接。继续获取百度授权链接？',
        ))
      )
        return
      const result = await api<{ connected: boolean; url?: string }>('baidu/login', 'POST', {
        confirm: true,
      })
      setAuth(result.url ?? '')
      if (result.connected) await account.reload()
    })
  }
  function disconnect() {
    void task.run(async () => {
      if (!(await approve('断开 Easy GEO 的百度网盘连接？本机和网盘中的文件均会保留。'))) return
      await api('baidu', 'DELETE')
      onDisconnect()
      setAuth('')
      await account.reload()
    })
  }
  return { account, task, auth, login, disconnect, connected: account.data?.connected }
}

function BaiduLogin({ account, auth, login, task }: ReturnType<typeof useBaiduConnection>) {
  if (account.error || account.data?.error)
    return (
      <div className="ws-row">
        {account.data?.error && (
          <>
            <p className="ws-alert">{account.data.error}</p>
            <a href="https://github.com/baidu-netdisk/bdpan-storage" target="_blank" rel="noreferrer">
              查看百度官方工具说明
            </a>
          </>
        )}
        <button onClick={account.reload}>重新检测</button>
      </div>
    )
  if (!account.data) return null
  return (
    <div className="ws-row">
      {auth && (
        <a href={auth} rel="noreferrer" target="_blank">
          打开百度授权页 ↗
        </a>
      )}
      <button className="ws-cta" disabled={task.busy} onClick={login}>
        {auth ? '已授权，检查连接' : '连接百度账号'}
      </button>
    </div>
  )
}

export function BaiduAccount({
  onDisconnect,
  revision,
  browse,
}: {
  onDisconnect: () => void
  revision: number
  browse: (initial: Target | 'backup') => void
}) {
  const connection = useBaiduConnection(onDisconnect, revision)
  const directory = useDirectory(revision)
  const authorized = directory.data?.connected
  const { account, task, connected, auth, disconnect } = connection
  const failed = account.error || account.data?.error
  const status = failed
    ? '检测失败'
    : !account.data
      ? '检测中…'
      : connected
        ? '已连接'
        : auth
          ? '等待授权'
          : '未连接'
  return (
    <section className="card ws ws-stack ws-pad bd-account" aria-label="百度网盘账号">
      <div className="ws-between">
        <div>
          <div className="ws-row">
            <Cloud size={21} />
            <h2>百度网盘</h2>
            {authorized && (
              <small>
                <i className="dot connected" />
                目录已授权
              </small>
            )}
            <small>bdpan</small>
            <small role="status">
              <i
                className={'dot ' + (failed ? 'error' : connected ? 'connected' : auth ? 'opening' : '')}
              />
              {status}
            </small>
            {!failed && account.data?.username && <bdi>{account.data.username}</bdi>}
            {account.data?.open && <small>其他授权目录已连接</small>}
          </div>
          <small>
            {authorized
              ? '可浏览已授权目录，选择素材下载或分发到多个平台。'
              : '登录百度选择文件夹或全盘。bdpan 仍可用于应用目录和分享链接。'}
          </small>
        </div>
        <div className="ws-row">
          <button
            className={authorized ? '' : 'ws-cta'}
            disabled={task.busy}
            onClick={() => browse('oauth')}
          >
            <ShieldCheck size={16} />
            {authorized ? '管理目录授权' : '授权网盘目录'}
          </button>
          {(account.data || authorized) && (
            <button
              className={authorized ? 'ws-cta' : ''}
              disabled={task.busy}
              onClick={() => browse(!authorized && !connected && account.data?.open ? 'open' : 'drive')}
            >
              <FolderOpen size={16} />
              浏览网盘
            </button>
          )}
          {(authorized || connected || account.data?.open) && (
            <button disabled={task.busy} onClick={() => browse('backup')}>
              <CloudUpload size={16} />
              上传到网盘
            </button>
          )}
          {connected && !failed ? (
            <button disabled={task.busy} onClick={disconnect}>
              {authorized ? '断开 bdpan' : '断开连接'}
            </button>
          ) : (
            !authorized && <BaiduLogin {...connection} />
          )}
        </div>
      </div>
      {account.error}
      {task.notice}
    </section>
  )
}

export function BaiduDrive({
  type,
  initial,
  limit,
  maxBytes,
  items,
  settings,
  canAuto,
  close,
  apply,
  distribute,
}: Props) {
  const connection = useBaiduConnection(() => {
    if (settings.target === 'drive') settings.disconnect()
  })
  const { account, task, connected, disconnect } = connection
  const directory = useDirectory()
  const authorized = directory.data?.connected
  const grantId = directory.data?.id
  const staleFolder = settings.target === 'oauth' && settings.grantId !== grantId
  const [selectedTab, select] = useState<keyof typeof labels | undefined>(initial)
  const tab =
    selectedTab ??
    (authorized || directory.data?.pending || directory.data?.configured || account.data?.error
      ? 'oauth'
      : 'drive')
  const [choosing, choose] = useState<Target>()
  const target =
    tab === 'share'
      ? 'drive'
      : settings.chosen
        ? settings.target
        : authorized
          ? 'oauth'
          : !connected && account.data?.open
            ? 'open'
            : 'drive'
  const folder = target === settings.target && !staleFolder ? settings.folder : ''
  const destinationId = target === 'oauth' ? grantId : undefined
  const credential = useRef<HTMLInputElement>(null)
  const [remember, setRemember] = useState(false)
  const [link, setLink] = useState(''),
    [pwd, setPwd] = useState('')
  const [listing, setListing] = useState<Listing>()
  const [place, go] = useState<Browse>({ source: 'drive' })
  const [parents, setParents] = useState<Browse[]>([])
  const [picked, pick] = useState<(Entry & { location: Browse })[]>([])
  const [filter, search] = useState('')
  const [progress, report] = useState('')
  const [transfer, setTransfer] = useState<{ id: string; total: number }>()
  const [saved, save] = useState<Record<string, string>>({})
  const [uploading, setUploading] = useState<Progress>()
  const [localFiles, setLocalFiles] = useState<File[]>([])
  const [uploaded, setUploaded] = useState<string[]>([])
  const localInput = useRef<HTMLInputElement>(null)
  const [completed, record] = useState<Media[]>([])
  const downloaded = useRef(new Set<string>())
  const left = useRef(false)
  const importing = tab !== 'backup'
  const source = tab === 'backup' ? target : tab
  const available =
    source === 'oauth'
      ? authorized && !directory.data?.pending
      : source === 'open'
        ? account.data?.open
        : connected
  const needsFolder =
    target === 'oauth' && (staleFolder || (!folder && !directory.data?.paths?.includes('/')))
  const relative = listing ? (place.path ?? '').replace(/^\//, '') : ''
  const busy = task.busy
  const video = type === 'video'
  const library = type === 'library'
  const format = library ? 'MP4、MOV、JPG、PNG' : video ? 'MP4、MOV' : 'JPG、PNG'
  const remaining = limit - completed.length
  const replacesVideo = video && items.some((m) => m.kind === 'video')
  const visible =
    listing?.items.filter((f) => f.name.toLowerCase().includes(filter.trim().toLowerCase())) ?? []

  async function list(next: Browse, stack: Browse[] = []) {
    if (next.source === 'oauth') next = { ...next, grantId }
    const result = await api<Listing>('baidu/list', 'POST', next)
    setListing(result)
    go(next)
    setParents(stack)
    search('')
  }
  function jump(value: string, source: Target) {
    void task.run(async () => {
      const path = folderInput(value, source)
      const parts = path ? path.split('/') : []
      await list(
        { source, path: browsePath(path, source) },
        parts.map((_, i) => ({ source, path: browsePath(parts.slice(0, i).join('/'), source) })),
      )
    })
  }
  function reset() {
    setListing(undefined)
    pick([])
    search('')
    setParents([])
    report('')
  }
  useEffect(() => {
    reset()
    if (
      (tab === 'open' || tab === 'drive' || tab === 'oauth') &&
      available &&
      (selectedTab || directory.data || directory.error)
    )
      void task.run(() => list({ source: tab }))
  }, [tab, available, directory.data?.id, !!directory.data, !!directory.error])
  function reason(file: Entry) {
    if (file.dir) return ''
    const isVideo = /\.(mp4|mov)$/i.test(file.name)
    const isPhoto = /\.(png|jpe?g)$/i.test(file.name)
    if (!(library ? isVideo || isPhoto : video ? isVideo : isPhoto)) return '格式不符'
    if (file.size > (library && isPhoto ? 20 * 1024 ** 2 : maxBytes)) return '超过上限'
    if (!file.size) return '空文件'
    return ''
  }
  function fileKey(location: Browse, key: string) {
    return JSON.stringify([location.source, location.link, key])
  }
  function pickFolder() {
    void task.run(async () => {
      if (!listing) return
      const next = [...picked]
      const seen = new Set(next.map((item) => item.key))
      for (let page = 1; ; page++) {
        if (left.current) return
        const location = { ...place, page }
        const result =
          page === (place.page ?? 1) ? listing : await api<Listing>('baidu/list', 'POST', location)
        for (const item of result.items) {
          if (
            item.dir ||
            reason(item) ||
            seen.has(item.key) ||
            downloaded.current.has(fileKey(location, item.key))
          )
            continue
          if (next.length >= remaining)
            throw Error('本目录素材超过剩余可选数量，请分批勾选。当前选择未改变。')
          seen.add(item.key)
          next.push({ ...item, location })
        }
        if (!result.more) break
        if (page >= 100) throw Error('目录过大，请按页选择素材。当前选择未改变。')
      }
      if (!next.length) throw Error('这个目录下没有可导入的素材，请检查文件格式或进入子文件夹。')
      pick(next)
    })
  }
  function importSelected(done: (items: Media[]) => void) {
    void task.run(async () => {
      if (
        tab === 'share' &&
        !(await approve(
          '将以下文件转存到「' +
            displayFolder(folder) +
            '」下的新文件夹，再下载到本机素材库。转存会占用网盘空间。\n' +
            picked.map((x) => x.name).join('\n'),
        ))
      )
        return
      if (replacesVideo && !(await approve('用所选视频替换稿件中的视频？原视频仍保存在本机素材库。')))
        return
      const added = [...completed]
      try {
        for (const [i, { key, name, size: bytes, location }] of picked.entries()) {
          const downloadId = account.data?.downloadProgress ? crypto.randomUUID() : undefined
          if (downloadId) setTransfer({ id: downloadId, total: bytes })
          report(
            (tab === 'share' ? '正在转存并下载 ' : '正在下载 ') +
              (i + 1) +
              '/' +
              picked.length +
              ' · ' +
              name,
          )
          const m = await api<Media>('baidu/import', 'POST', {
            ...location,
            ...(tab === 'share' ? { folder } : {}),
            key,
            name,
            downloadId,
            size: bytes,
            confirm: true,
          })
          if (left.current) return
          added.push(m)
          downloaded.current.add(fileKey(location, key))
          record([...added])
          pick((prev) => prev.filter((x) => x.key !== key))
        }
        done(added)
      } finally {
        setTransfer(undefined)
        report('')
      }
    })
  }
  function toggle(f: Entry) {
    const selected = { ...f, location: place }
    pick((prev) =>
      prev.some((x) => x.key === f.key)
        ? prev.filter((x) => x.key !== f.key)
        : remaining === 1
          ? [selected]
          : [...prev, selected],
    )
  }
  function backup(m: Media) {
    void task.run(async () => {
      if (
        !(await approve(
          '将「' +
            m.name +
            '」上传到百度网盘「' +
            displayFolder(folder, target) +
            '」？同名文件会保留。',
        ))
      )
        return
      report('正在备份 ' + m.name)
      try {
        const r = await backupMedia(m.id, folder, target, destinationId)
        save((prev) => ({ ...prev, [m.id]: r.name }))
      } finally {
        report('')
      }
    })
  }
  function destination(path: string, source: Target) {
    if (staleFolder || !settings.chosen || path !== settings.folder || source !== settings.target) {
      settings.choose(path, source, source === 'oauth' ? grantId : undefined)
      save({})
      setUploaded([])
    }
    choose(undefined)
  }
  function sendLocal() {
    void task.run(async () => {
      if (
        !(await approve(
          '将以下文件保存到本机素材库，并上传到百度网盘「' +
            displayFolder(folder, target) +
            '」？同名文件会保留。\n' +
            localFiles.map((f) => f.name).join('\n'),
        ))
      )
        return
      try {
        for (const file of localFiles) {
          if (left.current) break
          const form = new FormData()
          form.append('file', file)
          const media = await uploadLocal<Media>('media', form, file.name, setUploading)
          if (left.current) break
          report('正在上传 ' + file.name)
          const result = await backupMedia(media.id, folder, target, destinationId)
          setLocalFiles((files) => files.filter((f) => f !== file))
          setUploaded((names) => [...names, result.name])
          report('')
        }
      } finally {
        report('')
      }
    })
  }
  return (
    <Panel
      title="百度网盘"
      close={() => {
        if (document.querySelector('.decision')) return
        left.current = true
        close()
      }}
    >
      <div className="bd-drive ws-stack">
        <div className="ws-between">
          <div className="ws-row bd-tabs">
            {(Object.keys(labels) as (keyof typeof labels)[]).map((id) => {
              const Icon = icons[id]
              return (
                <button
                  key={id}
                  aria-pressed={id === tab}
                  disabled={busy}
                  className={id === tab ? 'ws-selected' : ''}
                  onClick={() => select(id)}
                >
                  <Icon size={16} />
                  {labels[id]}
                </button>
              )
            })}
          </div>
          {connected && (tab === 'drive' || tab === 'share') && (
            <div className="ws-row">
              {account.data?.username && <bdi>{account.data.username}</bdi>}
              <button disabled={busy} onClick={disconnect}>
                断开连接
              </button>
            </div>
          )}
        </div>
        {account.error}
        {uploading ? (
          <UploadProgress {...uploading} />
        ) : progress ? (
          <p role="status" className="ws-banner bd-progress">
            {progress}
            {transfer && <DownloadProgress key={transfer.id} {...transfer} />}
            <small>
              返回后当前文件仍会继续传输{importing ? '，成功后可从「已上传文件」选择' : ''}。
            </small>
          </p>
        ) : (
          task.notice
        )}
        {(tab === 'oauth' || (tab === 'backup' && source === 'oauth' && !available)) && (
          <BaiduOAuth
            directory={directory}
            manage={initial === 'oauth'}
            busy={busy}
            reset={() => {
              if (settings.target === 'oauth') settings.disconnect()
            }}
          />
        )}
        {!available && source !== 'open' && source !== 'oauth' && (account.data || account.error) && (
          <div className="bd-connect ws-stack">
            <Cloud size={32} />
            <h3>连接百度网盘</h3>
            <p>从自己的网盘或分享链接导入素材，也可以把本机素材备份到网盘。导入后仍需核对并确认发布。</p>
            <BaiduLogin {...connection} />
          </div>
        )}
        {tab === 'open' && account.data && (account.data.temporary || account.data.remembered) && (
          <div className="ws-between">
            <small>
              {!account.data.open
                ? '本机无法解密原授权，请断开后重新连接。'
                : account.data.remembered
                  ? '已在本机加密保存，授权过期或撤销后需要重新连接。'
                  : '本次为临时授权，服务重启后清除。'}
            </small>
            <button
              disabled={busy}
              onClick={() =>
                void task.run(async () => {
                  if (!(await approve('断开其他授权目录并清除本机保存的开放平台授权？'))) return
                  await api('baidu/open', 'DELETE')
                  if (settings.target === 'open') settings.disconnect()
                  await account.reload()
                })
              }
            >
              断开其他授权目录
            </button>
          </div>
        )}
        {tab === 'open' && !account.data?.open && account.data && !account.data.remembered && (
          <div className="bd-connect ws-stack">
            <h3>浏览其他网盘目录</h3>
            <p>
              百度网盘工具的默认授权仅限「我的应用数据/bdpan」。如有百度网盘开放平台授权，可在这里连接并浏览允许访问的目录，上传还需要目标目录的写入权限。
            </p>
            <p>仅在可信设备上保存授权。请勿输入百度密码或浏览器 Cookie。</p>
            <label>
              开放平台 Access Token
              <input
                type="password"
                ref={credential}
                disabled={busy}
                autoComplete="off"
                maxLength={2048}
              />
            </label>
            <label className="ws-check">
              <input
                type="checkbox"
                checked={remember}
                disabled={busy}
                onChange={(e) => setRemember(e.target.checked)}
              />
              在本机加密保存授权，重启后继续使用至令牌过期
            </label>
            <div className="ws-row">
              <button
                className="ws-cta"
                disabled={busy}
                onClick={() =>
                  void task.run(async () => {
                    const token = credential.current?.value.trim()
                    if (!token) throw Error('请填写百度网盘开放平台授权令牌')
                    if (credential.current) credential.current.value = ''
                    await api('baidu/open', 'POST', { token, remember, confirm: true })
                    setRemember(false)
                    await account.reload()
                  })
                }
              >
                连接并浏览
              </button>
              <a href="https://pan.baidu.com/union" target="_blank" rel="noreferrer">
                百度网盘开放平台 ↗
              </a>
              <a href="https://pan.baidu.com/disk/main" target="_blank" rel="noreferrer">
                打开百度网盘网页版 ↗
              </a>
            </div>
          </div>
        )}
        {available && (tab === 'backup' || tab === 'share') && (
          <div className="ws-between bd-target">
            <div>
              <small>{tab === 'backup' ? '上传到' : '转存到'}</small>
              <b>{needsFolder ? '请选择已授权的文件夹' : displayFolder(folder, target)}</b>
            </div>
            <div className="ws-row">
              <button disabled={busy} onClick={() => choose(target)}>
                <FolderOpen size={16} />
                选择文件夹
              </button>
              {tab === 'backup' &&
                (['oauth', 'drive', 'open'] as const).map((other) =>
                  other !== target &&
                  (other === 'oauth'
                    ? authorized
                    : other === 'drive'
                      ? connected
                      : account.data?.open) ? (
                    <button key={other} disabled={busy} onClick={() => choose(other)}>
                      {other === 'oauth'
                        ? '选择授权网盘目录'
                        : other === 'drive'
                          ? '选择应用目录'
                          : '选择其他授权目录'}
                    </button>
                  ) : null,
                )}
            </div>
          </div>
        )}
        {available && tab === 'backup' && !needsFolder && (
          <>
            <div className="bd-local ws-stack">
              <div className="ws-between">
                <div>
                  <h3>从本机上传</h3>
                  <small>可多选视频、图片。原件保留在素材库，网盘同名文件不会被覆盖。</small>
                </div>
                <input
                  hidden
                  ref={localInput}
                  type="file"
                  multiple
                  accept=".mp4,.mov,.png,.jpeg,.jpg"
                  aria-label="本地上传文件"
                  onChange={(e) => {
                    const files = Array.from(e.target.files ?? [])
                    e.target.value = ''
                    if (files.length) setLocalFiles(files)
                  }}
                />
                <button disabled={busy} onClick={() => localInput.current?.click()}>
                  选择本地文件
                </button>
              </div>
              {localFiles.map((file, i) => (
                <div key={i} className="ws-between bd-item">
                  <span>
                    {file.name} · {size(file.size)}
                  </span>
                  <button
                    disabled={busy}
                    onClick={() => setLocalFiles((files) => files.filter((f) => f !== file))}
                  >
                    移除
                  </button>
                </div>
              ))}
              {localFiles.length > 0 && (
                <button className="ws-cta" disabled={busy} onClick={sendLocal}>
                  确认上传（{localFiles.length}）
                </button>
              )}
              {uploaded.length > 0 && (
                <div role="status" className="ws-banner">
                  已上传到 {displayFolder(folder, target)} · {uploaded.join('、')}
                </div>
              )}
            </div>
            <small>上传文件夹在当前页面生效，更换文件夹或刷新页面会关闭自动备份。</small>
            {canAuto && (
              <label className="ws-check bd-auto">
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={settings.active}
                  onChange={(e) => {
                    settings.choose(folder, target, destinationId)
                    settings.change(e.target.checked)
                  }}
                />
                本页后续上传的本地{video ? '视频' : '图片'}自动备份，刷新后关闭
              </label>
            )}
            {library && <LibraryUploads busy={busy} backup={backup} saved={saved} />}
            {!library && items.length > 0 && <h3>当前稿件</h3>}
            {!library &&
              items.map((m) => (
                <div className="ws-between bd-item" key={m.id}>
                  <span>
                    {m.name} · {size(m.size)}
                  </span>
                  {saved[m.id] ? (
                    <small>已保存为 {saved[m.id]}</small>
                  ) : (
                    <button disabled={busy} onClick={() => backup(m)}>
                      <CloudUpload size={15} />
                      上传到网盘
                    </button>
                  )}
                </div>
              ))}
            {!library && !items.length && (
              <small>
                当前稿件还没有素材。
                {canAuto
                  ? '可先开启自动备份，再返回编辑器选择本地文件。'
                  : '插入本机图片后可以在此备份。'}
              </small>
            )}
          </>
        )}
        {available && importing && (
          <>
            {tab === 'share' && (
              <div className="ws-row bd-share">
                <label>
                  分享链接
                  <input
                    type="url"
                    autoComplete="off"
                    disabled={busy}
                    placeholder="https://pan.baidu.com/s/…"
                    value={link}
                    onPaste={(e) => {
                      const text = e.clipboardData.getData('text')
                      const url = text.match(
                        /https:\/\/pan\.baidu\.com\/s\/[a-zA-Z0-9_-]+(?:\?[^\s，。]*)?/,
                      )?.[0]
                      if (!url) return
                      e.preventDefault()
                      const parsed = new URL(url)
                      const code =
                        parsed.searchParams.get('pwd') || text.match(/提取码[：:\s]*([a-z0-9]{4})/i)?.[1]
                      reset()
                      setLink(parsed.origin + parsed.pathname)
                      setPwd(code ?? '')
                    }}
                    onChange={(e) => {
                      reset()
                      setLink(e.target.value)
                    }}
                  />
                </label>
                <label>
                  提取码（可选）
                  <input
                    type="password"
                    autoComplete="off"
                    disabled={busy}
                    placeholder="4 位"
                    value={pwd}
                    maxLength={4}
                    onChange={(e) => {
                      reset()
                      setPwd(e.target.value)
                    }}
                  />
                </label>
                <button
                  disabled={busy || !link.trim()}
                  onClick={() => void task.run(() => list({ source: 'share', link, pwd }))}
                >
                  读取分享
                </button>
              </div>
            )}
            {tab === 'drive' && (
              <div className="bd-scope">
                <span>
                  bdpan 仅能访问「我的应用数据/bdpan」。要浏览其他文件夹，请切换到「目录授权」。
                </span>
                <a href="https://pan.baidu.com/disk/main" target="_blank" rel="noreferrer">
                  打开百度网盘网页版 ↗
                </a>
              </div>
            )}
            {tab === 'open' && (
              <div className="ws-between">
                <small>开放平台授权可能属于其他账号。仅能读写百度允许访问的目录。</small>
              </div>
            )}
            {tab === 'share' && (
              <small>先查看分享内容。确认导入后仅转存所选文件，网盘会保留副本。</small>
            )}
            {listing?.virtual && (
              <small>这里只显示通往已授权目录的文件夹。进入授权目录后可以选择素材和上传位置。</small>
            )}
            {(tab === 'drive' || tab === 'open' || tab === 'oauth') && (
              <FolderAddress
                key={tab + relative}
                target={tab}
                disabled={busy}
                visit={(value) => jump(value, tab)}
              />
            )}
            <div className="ws-between">
              {tab === 'drive' || tab === 'open' || tab === 'oauth' ? (
                <FolderTrail
                  target={tab}
                  path={relative}
                  disabled={busy}
                  open={(path) =>
                    void task.run(() =>
                      list(
                        { source: tab, path: browsePath(path, tab) },
                        parents.slice(0, path ? path.split('/').length : 0),
                      ),
                    )
                  }
                />
              ) : (
                <b>
                  {labels[tab]}
                  {listing && place.path ? ' / ' + place.path.replace(/^[/]/, '') : ''}
                </b>
              )}
              <div className="ws-row">
                {(tab === 'drive' || tab === 'open' || tab === 'oauth') &&
                  listing &&
                  !listing.virtual && (
                    <>
                      <button
                        disabled={busy}
                        onClick={() =>
                          void task.run(async () => {
                            const child = await newFolder(
                              relative,
                              tab,
                              tab === 'oauth' ? grantId : undefined,
                            )
                            if (child)
                              await list({ source: tab, path: browsePath(child, tab) }, [
                                ...parents,
                                place,
                              ])
                          })
                        }
                      >
                        <FolderPlus size={15} />
                        新建文件夹
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => {
                          destination(relative, tab)
                          select('backup')
                        }}
                      >
                        <CloudUpload size={15} />
                        上传到此目录
                      </button>
                    </>
                  )}
                {!!parents.length && (
                  <button
                    disabled={busy}
                    onClick={() => void task.run(() => list(parents.at(-1)!, parents.slice(0, -1)))}
                  >
                    上一级
                  </button>
                )}
                {(listing || tab !== 'share') && (
                  <button
                    disabled={busy}
                    onClick={() => void task.run(() => list(listing ? place : { source: tab }, parents))}
                  >
                    <RefreshCw size={14} />
                    刷新列表
                  </button>
                )}
              </div>
            </div>
            {listing && (
              <>
                {!listing.virtual && (library || remaining > 1) && (
                  <div className="ws-between">
                    <small>
                      选取当前目录所有分页中符合格式和大小要求的素材，不含子文件夹。
                      {filter && '请先清空筛选。'}
                    </small>
                    <button disabled={busy || !!filter || !remaining} onClick={pickFolder}>
                      <CheckSquare size={15} /> 选取本目录素材
                    </button>
                  </div>
                )}
                {(listing.items.length > 8 || filter) && (
                  <input
                    type="search"
                    aria-label="筛选本页文件"
                    placeholder="按名称筛选本页文件和文件夹"
                    value={filter}
                    onChange={(e) => search(e.target.value)}
                  />
                )}
                <div className="bd-list">
                  {!listing.items.length && <p>这个目录暂时没有文件</p>}
                  {!!listing.items.length && !visible.length && <p>本页没有匹配的文件</p>}
                  {visible.map((f) => {
                    const chosen = picked.some((x) => x.key === f.key)
                    const Icon = f.dir ? Folder : /\.(mp4|mov)$/i.test(f.name) ? FileVideo : FileImage
                    const unavailable = downloaded.current.has(fileKey(place, f.key))
                      ? '已下载'
                      : reason(f)
                    return (
                      <button
                        key={f.key}
                        className={chosen ? 'ws-selected' : ''}
                        aria-pressed={f.dir ? undefined : chosen}
                        disabled={
                          busy ||
                          !!unavailable ||
                          (!f.dir &&
                            !chosen &&
                            (remaining <= 0 || (remaining > 1 && picked.length >= remaining)))
                        }
                        onClick={() =>
                          f.dir
                            ? void task.run(() =>
                                list({ ...place, path: f.path, page: 1 }, [...parents, place]),
                              )
                            : toggle(f)
                        }
                      >
                        <Icon size={18} />
                        <span>{f.name}</span>
                        <small>{f.dir ? '打开' : unavailable || size(f.size)}</small>
                        {!f.dir &&
                          !unavailable &&
                          (chosen ? <CheckSquare size={17} /> : <Square size={17} />)}
                      </button>
                    )
                  })}
                </div>
                {((place.page ?? 1) > 1 || listing.more) && (
                  <div className="ws-row">
                    <button
                      disabled={busy || (place.page ?? 1) === 1}
                      onClick={() =>
                        void task.run(() => list({ ...place, page: (place.page ?? 1) - 1 }, parents))
                      }
                    >
                      上一页
                    </button>
                    <small>第 {place.page ?? 1} 页</small>
                    <button
                      disabled={busy || !listing.more}
                      onClick={() =>
                        void task.run(() => list({ ...place, page: (place.page ?? 1) + 1 }, parents))
                      }
                    >
                      下一页
                    </button>
                  </div>
                )}
              </>
            )}
            {picked.length > 0 && (
              <div className="ws-row bd-selected">
                <small>已选 {picked.length} 个</small>
                {picked.map((f) => (
                  <button
                    key={f.key}
                    disabled={busy}
                    title={f.path}
                    aria-label={'取消选择 ' + f.name}
                    onClick={() => toggle(f)}
                  >
                    {f.name}
                    <X size={13} />
                  </button>
                ))}
                {picked.length > 1 && (
                  <button disabled={busy} onClick={() => pick([])}>
                    清空选择
                  </button>
                )}
              </div>
            )}
            <div className="ws-between bd-actions">
              <small>
                {library
                  ? '视频 MP4、MOV ≤ 2 GB · 图片 JPG、PNG ≤ 20 MB'
                  : format + ' · 单个文件最大 ' + size(maxBytes)}{' '}
                · 可选 {remaining} 个
              </small>
              {completed.length > 0 && !busy && (
                <button onClick={() => apply(completed)}>
                  仅使用已导入的 {completed.length} 个文件
                </button>
              )}
              <div className="ws-row">
                <button
                  className={distribute ? '' : 'ws-cta'}
                  disabled={!picked.length || busy}
                  onClick={() => importSelected(apply)}
                >
                  <CloudDownload size={16} />
                  {tab === 'share'
                    ? '转存并导入'
                    : library
                      ? '下载到素材库'
                      : replacesVideo
                        ? '替换稿件视频'
                        : '导入到稿件'}
                  {picked.length ? '（' + picked.length + '）' : ''}
                </button>
                {distribute && (
                  <button
                    className="ws-cta"
                    disabled={busy || !(picked.length || completed.length)}
                    onClick={() => (picked.length ? importSelected(distribute) : distribute(completed))}
                  >
                    <Send size={16} />
                    下载并分发
                    {picked.length || completed.length
                      ? '（' + (picked.length + completed.length) + '）'
                      : ''}
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
      {choosing && (
        <BaiduFolders
          target={choosing}
          grantId={choosing === 'oauth' ? grantId : undefined}
          initial={choosing === target ? folder : ''}
          close={() => choose(undefined)}
          select={(path) => destination(path, choosing)}
        />
      )}
    </Panel>
  )
}

function LibraryUploads({
  busy,
  backup,
  saved,
}: {
  busy: boolean
  backup: (m: Media) => void
  saved: Record<string, string>
}) {
  const assets = useData<Media[]>('assets', [])
  const [filter, search] = useState('')
  const [count, show] = useState(12)
  const matches = assets.data.filter((m) => m.name.toLowerCase().includes(filter.trim().toLowerCase()))
  return (
    <>
      <div className="ws-between">
        <h3>从素材库上传</h3>
        <input
          type="search"
          aria-label="搜索素材库"
          placeholder="搜索素材文件名"
          value={filter}
          onChange={(e) => {
            search(e.target.value)
            show(12)
          }}
        />
      </div>
      {assets.error}
      {!matches.length && <small>没有匹配的素材。</small>}
      {matches.slice(0, count).map((m) => (
        <div key={m.id} className="ws-between bd-item">
          <span>
            {m.name} · {size(m.size)}
          </span>
          {saved[m.id] ? (
            <small>已保存为 {saved[m.id]}</small>
          ) : (
            <button disabled={busy} onClick={() => backup(m)}>
              <CloudUpload size={15} />
              上传到网盘
            </button>
          )}
        </div>
      ))}
      {matches.length > count && <button onClick={() => show(count + 20)}>显示更多</button>}
    </>
  )
}
