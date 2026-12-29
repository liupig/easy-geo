import { useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  ChevronRight,
  File as FileIcon,
  FolderSearch,
  Search,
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
import { DriveArtwork } from './DriveArtwork.tsx'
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
  initial?: keyof typeof labels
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
  oauth: '我的网盘',
  drive: '应用目录',
  share: '分享链接',
  backup: '备份到网盘',
  open: '其他授权目录',
}
const icons = { oauth: Cloud, drive: Folder, share: Link2, open: ShieldCheck, backup: CloudUpload }
const descriptions = {
  oauth: '选择授权文件夹或全盘',
  drive: '我的应用数据 / bdpan',
  share: '提取他人分享的素材',
  backup: '上传本机或素材库文件',
  open: '手动连接访问令牌',
}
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
      <button className="ws-cta bd-cli-login" disabled={task.busy} onClick={login}>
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
  browse: (initial: keyof typeof labels) => void
}) {
  const connection = useBaiduConnection(onDisconnect, revision)
  const directory = useDirectory(revision)
  const authorized = directory.data?.connected
  const { account, task, connected, auth, disconnect } = connection
  const ready = authorized || connected || account.data?.open
  const pending = directory.data?.pending
  const status = ready
    ? '已连接'
    : pending || auth
      ? '等待授权'
      : !account.data && !account.error
        ? '检测中…'
        : '未连接'
  const scope = authorized
    ? directory.data?.paths?.includes('/')
      ? '全盘已授权'
      : '已授权 ' + directory.data?.paths?.length + ' 个目录'
    : connected
      ? '当前可访问「我的应用数据/bdpan」'
      : account.data?.open
        ? '已连接其他授权目录'
        : '选择网盘文件夹，下载素材或分发到多个平台'
  return (
    <section className="card ws ws-stack ws-pad bd-account" aria-label="百度网盘账号">
      <div className="bd-account-main">
        <DriveArtwork />
        <div className="bd-account-copy">
          <div className="ws-row">
            <h2>百度网盘</h2>
            <small role="status" className={'bd-state' + (ready ? ' is-ready' : '')}>
              <i />
              {status}
            </small>
            {!authorized && account.data?.username && <bdi>{account.data.username}</bdi>}
          </div>
          <small>{scope}</small>
        </div>
        <div className="ws-row bd-account-tools">
          {ready ? (
            <>
              <button
                className="ws-cta"
                disabled={task.busy}
                onClick={() =>
                  browse(!authorized && !connected && account.data?.open ? 'open' : 'drive')
                }
              >
                <FolderOpen size={16} />
                浏览网盘
              </button>
              <button disabled={task.busy} onClick={() => browse('backup')}>
                <CloudUpload size={16} />
                上传到网盘
              </button>
              {connected && (
                <button disabled={task.busy} onClick={() => browse('share')}>
                  <Link2 size={16} />
                  分享链接
                </button>
              )}
            </>
          ) : (
            <button className="ws-cta" disabled={task.busy} onClick={() => browse('oauth')}>
              <ShieldCheck size={16} />
              {pending ? '查看授权进度' : '授权网盘目录'}
            </button>
          )}
        </div>
      </div>
      <div className="bd-access">
        <div className="ws-row">
          <ShieldCheck size={15} />
          <small>
            {pending
              ? '等待你在百度确认授权'
              : authorized
                ? '登录凭证已加密 · 自动续期'
                : ready
                  ? '需要访问网盘里的其他文件夹？'
                  : '也可以只连接应用目录，使用分享链接和备份功能。'}
          </small>
          {ready && (
            <button disabled={task.busy} onClick={() => browse('oauth')}>
              {pending ? '查看授权进度' : authorized ? '管理目录授权' : '授权网盘目录'}
              <ChevronRight size={14} />
            </button>
          )}
        </div>
        {connected ? (
          <div className="ws-row">
            {authorized && <small>应用目录 · {account.data?.username || 'bdpan'}</small>}
            <button disabled={task.busy} onClick={disconnect}>
              {authorized ? '断开 bdpan' : '断开连接'}
            </button>
          </div>
        ) : (
          !account.data?.error && <BaiduLogin {...connection} />
        )}
        {account.data?.error && <button onClick={() => browse('share')}>设置分享链接</button>}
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
    (authorized ||
    (!connected && (directory.data?.pending || directory.data?.configured || account.data?.error))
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
  const [mediaFilter, setMediaFilter] = useState<'全部' | '视频' | '图片'>('全部')
  const [dragging, setDragging] = useState(false)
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
  const matchesKind = (f: Entry) =>
    mediaFilter === '全部' ||
    f.dir ||
    (mediaFilter === '视频' ? /\.(mp4|mov)$/i : /\.(png|jpe?g)$/i).test(f.name)
  const visible =
    listing?.items.filter(
      (f) => matchesKind(f) && f.name.toLowerCase().includes(filter.trim().toLowerCase()),
    ) ?? []
  const selectedBytes = picked.reduce((total, file) => total + file.size, 0)
  function addLocal(files: File[]) {
    if (!files.length || busy) return
    if (
      files.some(
        (file) =>
          !/\.(mp4|mov|png|jpe?g)$/i.test(file.name) ||
          !file.size ||
          file.size > (/\.(mp4|mov)$/i.test(file.name) ? 2 * 1024 ** 3 : 20 * 1024 ** 2),
      )
    ) {
      void task.run(async () => {
        throw Error(
          '请检查文件。视频支持 MP4、MOV，最大 2 GB。图片支持 JPG、PNG，最大 20 MB。不能上传空文件。',
        )
      })
      return
    }
    setLocalFiles((prev) => [
      ...prev,
      ...files.filter(
        (f) =>
          !prev.some((p) => p.name === f.name && p.size === f.size && p.lastModified === f.lastModified),
      ),
    ])
    setUploaded([])
  }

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
    setMediaFilter('全部')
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
            !matchesKind(item) ||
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
        for (const [index, file] of localFiles.entries()) {
          if (left.current) break
          const form = new FormData()
          form.append('file', file)
          const media = await uploadLocal<Media>('media', form, file.name, setUploading)
          if (left.current) break
          report(
            `正在上传 ${uploaded.length + index + 1}/${uploaded.length + localFiles.length} · ${file.name}`,
          )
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
      <div className="bd-shell">
        <nav className="bd-sidebar" aria-label="网盘功能">
          <div className="bd-tabs">
            {(Object.keys(labels) as (keyof typeof labels)[]).map((id) => {
              const Icon = icons[id]
              return (
                <button
                  key={id}
                  aria-label={labels[id]}
                  aria-pressed={id === tab}
                  disabled={busy}
                  className={id === tab ? 'ws-selected' : ''}
                  onClick={() => select(id)}
                >
                  <Icon size={19} />
                  <span>
                    {id === 'open' ? (
                      <>
                        <span className="bd-full-label">其他授权目录</span>
                        <span className="bd-short-label" aria-hidden="true">
                          手动授权
                        </span>
                      </>
                    ) : (
                      labels[id]
                    )}
                    <small aria-hidden="true">{descriptions[id]}</small>
                  </span>
                </button>
              )
            })}
          </div>
          <a
            className="bd-official"
            href="https://pan.baidu.com/disk/main"
            target="_blank"
            rel="noreferrer"
          >
            打开百度网盘网页版 ↗
          </a>
        </nav>
        <div className="bd-drive bd-content ws-stack">
          {tab !== 'oauth' && (
            <div className="ws-between bd-heading">
              <h3>
                {tab === 'drive'
                  ? '应用目录'
                  : tab === 'backup'
                    ? '上传到百度网盘'
                    : tab === 'open'
                      ? '其他授权目录'
                      : '从分享链接导入'}
              </h3>
              {connected && (tab === 'drive' || tab === 'share') && (
                <div className="ws-row bd-identity">
                  <small className="bd-state is-ready">
                    <i />
                    {account.data?.username || '已连接'}
                  </small>
                  <button disabled={busy} onClick={disconnect}>
                    断开连接
                  </button>
                </div>
              )}
            </div>
          )}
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
              <p>
                从自己的网盘或分享链接导入素材，也可以把本机素材备份到网盘。导入后仍需核对并确认发布。
              </p>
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
                <div
                  className={'bd-drop' + (dragging ? ' dragging' : '')}
                  onDragOver={(e) => {
                    e.preventDefault()
                    if (!busy) setDragging(true)
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    setDragging(false)
                    addLocal(Array.from(e.dataTransfer.files))
                  }}
                >
                  <DriveArtwork />
                  <div>
                    <h3>{dragging ? '松开以添加文件' : '拖放视频或图片到这里'}</h3>
                    <small>支持多选，原件保留在素材库。网盘同名文件不会被覆盖。</small>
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
                      addLocal(files)
                    }}
                  />
                  <button className="ws-cta" disabled={busy} onClick={() => localInput.current?.click()}>
                    <CloudUpload size={16} />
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
                    {localFiles.length
                      ? `已上传 ${uploaded.length}/${uploaded.length + localFiles.length}，还有 ${localFiles.length} 个待完成`
                      : `已上传到 ${displayFolder(folder, target)}，共 ${uploaded.length} 个文件`}
                    {' · '}
                    {uploaded.join('、')}
                  </div>
                )}
              </div>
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
                  自动备份本页新增的{video ? '视频' : '图片'}，更换目录或刷新页面后关闭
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
                          parsed.searchParams.get('pwd') ||
                          text.match(/提取码[：:\s]*([a-z0-9]{4})/i)?.[1]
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
                  <span>这里仅显示「我的应用数据/bdpan」里的文件。</span>
                  <button disabled={busy} onClick={() => select('oauth')}>
                    {authorized ? '浏览已授权目录' : '授权其他文件夹'} <ChevronRight size={14} />
                  </button>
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
              <div className="ws-between bd-tools">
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
                      className="bd-tool"
                      aria-label="上一级"
                      title="上一级"
                      disabled={busy}
                      onClick={() => void task.run(() => list(parents.at(-1)!, parents.slice(0, -1)))}
                    >
                      <ArrowUp size={16} />
                    </button>
                  )}
                  {(listing || tab !== 'share') && (
                    <button
                      className="bd-tool"
                      aria-label="刷新列表"
                      title="刷新列表"
                      disabled={busy}
                      onClick={() =>
                        void task.run(() => list(listing ? place : { source: tab }, parents))
                      }
                    >
                      <RefreshCw size={14} />
                    </button>
                  )}
                </div>
              </div>
              {listing && (
                <>
                  {!listing.virtual && (
                    <div className="bd-filters">
                      {library && (
                        <div className="bd-kinds" role="group" aria-label="素材类型">
                          {(['全部', '视频', '图片'] as const).map((k) => (
                            <button
                              key={k}
                              disabled={busy}
                              aria-pressed={mediaFilter === k}
                              onClick={() => setMediaFilter(k)}
                            >
                              {k}
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="bd-search">
                        <Search size={15} />
                        <input
                          type="search"
                          aria-label="筛选本页文件"
                          placeholder="搜索本页文件"
                          value={filter}
                          onChange={(e) => search(e.target.value)}
                        />
                      </div>
                      {(library || remaining > 1) && (
                        <button
                          className="bd-pick"
                          disabled={busy || !!filter || !remaining}
                          onClick={pickFolder}
                          title="选择全部分页中的可用素材，不含子目录"
                        >
                          <CheckSquare size={15} />
                          选取本目录{mediaFilter === '全部' ? '素材' : mediaFilter}
                        </button>
                      )}
                      {filter && <small>搜索仅限本页，清空后可跨页选取。</small>}
                    </div>
                  )}
                  <div className="bd-list">
                    {!visible.length && (
                      <div className="bd-empty">
                        <FolderSearch size={32} />
                        <b>{!listing.items.length ? '这个目录暂时没有文件' : '本页没有匹配的文件'}</b>
                        {filter || mediaFilter !== '全部' ? (
                          <button
                            onClick={() => {
                              search('')
                              setMediaFilter('全部')
                            }}
                          >
                            清除筛选
                          </button>
                        ) : (
                          <small>
                            {tab === 'share'
                              ? '可以返回上一级，或更换分享链接。'
                              : '可以切换目录，或上传视频和图片。'}
                          </small>
                        )}
                      </div>
                    )}
                    {visible.map((f) => {
                      const chosen = picked.some((x) => x.key === f.key)
                      const Icon = f.dir
                        ? Folder
                        : /\.(mp4|mov)$/i.test(f.name)
                          ? FileVideo
                          : /\.(jpe?g|png)$/i.test(f.name)
                            ? FileImage
                            : FileIcon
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
                          <Icon
                            className={
                              'bd-file-icon ' +
                              (f.dir
                                ? 'folder'
                                : Icon === FileVideo
                                  ? 'video'
                                  : Icon === FileImage
                                    ? 'photo'
                                    : 'other')
                            }
                            size={19}
                          />
                          <span>{f.name}</span>
                          {f.dir ? (
                            <ChevronRight size={16} />
                          ) : (
                            <small>{unavailable || size(f.size)}</small>
                          )}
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
              {(listing && !listing.virtual) || picked.length > 0 || completed.length > 0 ? (
                <div className="bd-download">
                  {picked.length > 0 && (
                    <div className="ws-row bd-selected">
                      <small>
                        已选 {picked.length} 个 · {size(selectedBytes)}
                      </small>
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
                          onClick={() =>
                            picked.length ? importSelected(distribute) : distribute(completed)
                          }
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
                </div>
              ) : null}
            </>
          )}
        </div>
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
