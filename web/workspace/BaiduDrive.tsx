import { useEffect, useRef, useState } from 'react'
import {
  Check,
  Cloud,
  CloudDownload,
  CloudUpload,
  FileImage,
  FileVideo,
  Folder,
  Link2,
  RefreshCw,
} from 'lucide-react'
import type { Browse, Entry, Listing } from '../../src/baidu/files.ts'
import type { Kind, Media } from '../../src/shared.ts'
import { api } from './api.ts'
import { approve } from './Flow.tsx'
import { Panel, useData, useTask } from './ui.tsx'
import './baidu.css'

const backupMedia = (id: string) =>
  api<{ name: string; action: string }>('baidu/upload', 'POST', { id, confirm: true })

// Serial backups run independently of the editor. A failed write stops the batch.
export function useBaiduBackup(kind: Kind) {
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
        const result = await backupMedia(item.id)
        if (generation.current === current) setMessage('已备份到百度网盘 · ' + result.name)
      } catch (e) {
        if (generation.current !== current) return
        change(false)
        setMessage('本机素材已保留，自动备份已暂停。' + (e as Error).message)
      }
    })
  }
  return {
    active: enabled === kind,
    change,
    enqueue,
    message: !enabled || enabled === kind ? message : '',
  }
}

type Connection = { connected: boolean; open: boolean; username?: string; error?: string }
type Props = {
  type: 'video' | 'photo'
  limit: number
  maxBytes: number
  items: Media[]
  auto: boolean
  changeAuto: (on: boolean) => void
  canAuto: boolean
  close: () => void
  apply: (items: Media[]) => void
}
const labels = { drive: '我的网盘', share: '分享链接', open: '其他授权目录', backup: '备份到网盘' }
const icons = { drive: Cloud, share: Link2, open: Folder, backup: CloudUpload }
function size(n: number) {
  if (n < 1024) return n + ' B'
  const power = n >= 1024 ** 3 ? 3 : n >= 1024 ** 2 ? 2 : 1
  return Number((n / 1024 ** power).toFixed(1)) + ' ' + ['B', 'KB', 'MB', 'GB'][power]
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
}: {
  onDisconnect: () => void
  revision: number
}) {
  const connection = useBaiduConnection(onDisconnect, revision)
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
            <small role="status">
              <i
                className={'dot ' + (failed ? 'error' : connected ? 'connected' : auth ? 'opening' : '')}
              />
              {status}
            </small>
            {!failed && account.data?.username && <bdi>{account.data.username}</bdi>}
          </div>
          <small>在「内容发布」中备份本地素材，或从网盘和分享链接导入视频、图片。</small>
        </div>
        {connected && !failed ? (
          <button disabled={task.busy} onClick={disconnect}>
            断开连接
          </button>
        ) : (
          <BaiduLogin {...connection} />
        )}
      </div>
      {account.error}
      {task.notice}
    </section>
  )
}

export function BaiduDrive({
  type,
  limit,
  maxBytes,
  items,
  auto,
  changeAuto,
  canAuto,
  close,
  apply,
}: Props) {
  const connection = useBaiduConnection(() => changeAuto(false))
  const { account, task, connected, disconnect } = connection
  const [tab, select] = useState<keyof typeof labels>('drive')
  const [link, setLink] = useState(''),
    [pwd, setPwd] = useState('')
  const [listing, setListing] = useState<Listing>()
  const [place, go] = useState<Browse>({ source: 'drive' })
  const [parents, setParents] = useState<Browse[]>([])
  const [picked, pick] = useState<Entry[]>([])
  const [progress, report] = useState('')
  const [saved, save] = useState<Record<string, string>>({})
  const [completed, record] = useState<Media[]>([])
  const left = useRef(false)
  const importing = tab !== 'backup'
  const available = tab === 'open' || connected
  const busy = task.busy
  const video = type === 'video'
  const format = video ? 'MP4、MOV' : 'JPG、PNG'
  const remaining = limit - completed.length
  const replacesVideo = video && items.some((m) => m.kind === 'video')

  async function list(next: Browse, stack: Browse[] = []) {
    const result = await api<Listing>('baidu/list', 'POST', next)
    setListing(result)
    go(next)
    setParents(stack)
    pick([])
  }
  function reset() {
    setListing(undefined)
    pick([])
    setParents([])
    report('')
  }
  useEffect(() => {
    reset()
    if (tab === 'open' || (tab === 'drive' && connected)) void task.run(() => list({ source: tab }))
  }, [tab, connected])
  function reason(file: Entry) {
    if (file.dir) return ''
    if (!(video ? /\.(mp4|mov)$/i : /\.(png|jpe?g)$/i).test(file.name)) return '格式不符'
    if (file.size > maxBytes) return '超过上限'
    if (!file.size) return '空文件'
    return ''
  }
  function importSelected() {
    void task.run(async () => {
      if (
        tab === 'share' &&
        !(await approve(
          '将以下文件转存到「我的应用数据/bdpan」下的新文件夹，再下载到本机素材库。转存会占用网盘空间。\n' +
            picked.map((x) => x.name).join('\n'),
        ))
      )
        return
      if (replacesVideo && !(await approve('用所选视频替换稿件中的视频？原视频仍保存在本机素材库。')))
        return
      const added = [...completed]
      try {
        for (const { key, name, size } of picked) {
          report((tab === 'share' ? '正在转存并下载 ' : '正在下载 ') + name)
          const m = await api<Media>('baidu/import', 'POST', {
            ...place,
            key,
            name,
            size,
            confirm: true,
          })
          if (left.current) return
          added.push(m)
          record([...added])
          pick((prev) => prev.filter((x) => x.key !== key))
        }
        apply(added)
      } finally {
        report('')
      }
    })
  }
  function toggle(f: Entry) {
    pick((prev) =>
      prev.some((x) => x.key === f.key)
        ? prev.filter((x) => x.key !== f.key)
        : remaining === 1
          ? [f]
          : [...prev, f],
    )
  }
  function backup(m: Media) {
    void task.run(async () => {
      if (!(await approve('将「' + m.name + '」上传到百度网盘「我的应用数据/bdpan」？同名文件会保留。')))
        return
      report('正在备份 ' + m.name)
      try {
        const r = await backupMedia(m.id)
        save((prev) => ({ ...prev, [m.id]: r.name }))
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
              if (id === 'open' && !account.data?.open) return null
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
          {connected && (
            <div className="ws-row">
              {account.data?.username && <bdi>{account.data.username}</bdi>}
              <button disabled={busy} onClick={disconnect}>
                断开连接
              </button>
            </div>
          )}
        </div>
        {account.error}
        {progress ? (
          <p role="status" className="ws-banner">
            {progress}。返回后当前文件仍会继续传输{importing ? '，成功后可从「已上传文件」选择' : ''}。
          </p>
        ) : (
          task.notice
        )}
        {!available && (account.data || account.error) && (
          <div className="bd-connect ws-stack">
            <Cloud size={32} />
            <h3>连接百度网盘</h3>
            <p>从自己的网盘或分享链接导入素材，也可以把本机素材备份到网盘。导入后仍需核对并确认发布。</p>
            <BaiduLogin {...connection} />
          </div>
        )}
        {available && tab === 'backup' && (
          <>
            <p>保存原文件到「我的应用数据/bdpan」。同名文件保留，内容不同会另存副本。</p>
            {canAuto && (
              <label className="ws-check bd-auto">
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={auto}
                  onChange={(e) => changeAuto(e.target.checked)}
                />
                本页后续上传的本地{video ? '视频' : '图片'}自动备份，刷新后关闭
              </label>
            )}
            {items.map((m) => (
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
            {!items.length && (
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
              <small>
                当前显示「我的应用数据/bdpan」。其他目录的文件可先复制到这里，或使用已配置的开放平台授权。
              </small>
            )}
            {tab === 'open' && <small>读取开放平台令牌授权的目录，可能与当前连接的网盘账号不同。</small>}
            {tab === 'share' && (
              <small>先查看分享内容。确认导入后仅转存所选文件，网盘会保留副本。</small>
            )}
            <div className="ws-between">
              <b>
                {tab === 'drive' ? '我的应用数据/bdpan' : labels[tab]}
                {listing && place.path ? ' / ' + place.path.replace(/^[/]/, '') : ''}
              </b>
              <div className="ws-row">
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
                <div className="bd-list">
                  {!listing.items.length && <p>这个目录暂时没有文件</p>}
                  {listing.items.map((f) => {
                    const chosen = picked.some((x) => x.key === f.key)
                    const Icon = f.dir ? Folder : /\.(mp4|mov)$/i.test(f.name) ? FileVideo : FileImage
                    const unavailable = reason(f)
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
                        {chosen && <Check size={16} />}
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
            <div className="ws-between bd-actions">
              <small>
                {format} · 单个文件最大 {size(maxBytes)} · 可选 {remaining} 个
              </small>
              {completed.length > 0 && !busy && (
                <button onClick={() => apply(completed)}>
                  仅使用已导入的 {completed.length} 个文件
                </button>
              )}
              <button className="ws-cta" disabled={!picked.length || busy} onClick={importSelected}>
                <CloudDownload size={16} />
                {tab === 'share' ? '转存并导入' : replacesVideo ? '替换稿件视频' : '导入到稿件'}
                {picked.length ? '（' + picked.length + '）' : ''}
              </button>
            </div>
          </>
        )}
      </div>
    </Panel>
  )
}
