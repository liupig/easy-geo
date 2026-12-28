import { approve, askText } from './workspace/Flow.tsx'
import { EditorReviews } from './workspace/EditorReview.tsx'
import { useEffect, useState, useRef } from 'react'
import { Globe2, CheckCircle2, ExternalLink, Send, Plus, ArrowUp, Trash2 } from 'lucide-react'
import { site, resolved, type Draft, type Media } from '../src/shared.ts'
import {
  formats,
  networks,
  formatName,
  youtubeFormat,
  states,
  segments,
  mediaSpec,
  useBrowser,
  loginMethod,
  directAccount,
  needsTitle,
  type Network,
  type Format,
  type Overview,
  type DirectDraft,
  type DirectResult,
  type DirectAsset,
  type Connection,
  type AssetKind,
} from '../src/direct/catalog.ts'
import { api } from './workspace/api.ts'
import { Panel, useData, useTask, when, Photo } from './workspace/ui.tsx'
import './direct.css'
import { uploadLocal, UploadProgress, type Progress } from './workspace/Uploads.tsx'

export const emptyDirect: Overview = { connections: [], results: [], oauth: {}, instance: '' }
const name = (p: Network) => site(p).name
const bodyOf = (d: DirectDraft) => ({ ...d, assets: d.assets.map(({ name, ...a }) => a) })
const fresh = (f: Format): DirectDraft => ({ format: f, text: '', assets: [] })
const assetName = { photo: '图片', video: '视频', document: 'PDF' }
const instructions: Partial<Record<Network, string>> = {
  tiktok: '图集仅支持已验证域名。未审核应用仅可私密发布。',
  instagram: '专业账号 · Stories 需商业账号权限',
  linkedin: '可见范围 · 公开',
  x: 'X API 可能产生按量费用。',
  substack: '仅支持 Notes · 官网发布',
}
export function DirectSignIn({
  p,
  format,
  data,
  reload,
  onStart,
  disabled = false,
  additional = false,
  selected,
}: {
  p: Network
  format: Format
  data: Overview
  reload: () => Promise<void>
  onStart?: () => void
  disabled?: boolean
  additional?: boolean
  selected?: string
}) {
  const { busy, notice, run } = useTask()
  const [waiting, setWaiting] = useState(false)
  const watcher = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearInterval(watcher.current), [])
  const [problem, setProblem] = useState('')
  const path = 'direct/' + p + '/'
  const progress = p === 'youtube' ? data.youtubeLogin : p === 'x' ? data.xLogin : undefined
  const bound =
    !additional &&
    (p === 'youtube' || p === 'x') &&
    data.connections.find(
      (c) => c.network === p && c.mode === 'browser' && (!selected || c.generation === selected),
    )
  const reconnect =
    bound && (bound.needsLogin || (progress?.reconnect && progress.generation === bound.generation))
      ? bound
      : undefined
  const method = reconnect ? 'browser' : loginMethod(p, format, data.oauth)
  const studio = method === 'browser' ? progress : undefined
  const pending = !!studio && studio.phase !== 'error'
  const choice = useBrowser(p, format) ? undefined : data.choices?.[p]
  if (choice)
    return onStart ? (
      <button className="link" onClick={onStart}>
        选择身份
      </button>
    ) : (
      <div className="ws-stack">
        <b>选择用于投稿的账号</b>
        <div className="ws-row">
          {choice.accounts.map((a, index) => (
            <button
              key={a.id}
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await api(path + 'choose', 'POST', { request: choice.request, index })
                  await reload()
                })
              }
            >
              {a.label}
            </button>
          ))}
        </div>
        {notice}
      </div>
    )
  if (method === 'unavailable' && data.instance) return <small>服务尚未开通 {name(p)} 登录</small>
  async function start(checkOnly = false) {
    if ((pending || (studio?.canRetry && !reconnect)) && onStart) {
      onStart()
      return
    }
    setProblem('')
    const popup =
      method === 'oauth' ? window.open('about:blank', '_blank', 'popup,width=640,height=780') : null
    if (method === 'oauth' && !popup) throw Error('请允许本站打开登录窗口后重试')
    if (popup) {
      popup.opener = null
      popup.document.title = 'Easy GEO'
      popup.document.body.textContent = '正在打开 ' + name(p) + ' 登录页…'
    }
    try {
      const result = await api<{ method: 'browser' | 'oauth'; url?: string; pending?: boolean }>(
        path + (reconnect ? 'reconnect' : 'login'),
        'POST',
        {
          ...(reconnect ? { generation: reconnect.generation } : { format }),
          ...(checkOnly ? { checkOnly: true } : {}),
          ...(additional && !reconnect ? { additional: true } : {}),
        },
      )
      if (result.method === 'oauth') {
        if (!popup || !result.url || new URL(result.url).protocol !== 'https:')
          throw Error('登录方式已更新，请刷新后重试')
        popup.location.replace(result.url)
        setWaiting(true)
        const deadline = Date.now() + 600000
        window.clearInterval(watcher.current)
        watcher.current = window.setInterval(() => {
          if (!popup.closed && Date.now() < deadline) return
          window.clearInterval(watcher.current)
          setWaiting(false)
          void reload()
        }, 1000)
        onStart?.()
      } else {
        popup?.close()
        if (result.pending) onStart?.()
        await reload()
      }
    } catch (e) {
      popup?.close()
      setProblem((e as Error).message)
    }
  }
  return (
    <>
      <button
        className={onStart ? 'link login' : 'ws-cta'}
        disabled={disabled || busy || !data.instance || (pending && !onStart)}
        onClick={() => run(() => start())}
      >
        {pending
          ? studio.phase === 'checking'
            ? p === 'x'
              ? '核对账号'
              : '核对频道'
            : '等待登录'
          : busy
            ? '等待登录'
            : reconnect
              ? '重新登录'
              : studio?.canRetry
                ? '继续登录'
                : waiting
                  ? '重新登录'
                  : additional
                    ? '添加账号'
                    : '登录'}{' '}
        <ExternalLink size={14} />
      </button>
      {studio?.canRetry && !onStart && (
        <>
          <button
            className="secondary"
            disabled={disabled || busy}
            onClick={() => run(() => start(true))}
          >
            {p === 'x' ? '重新核对账号' : '重新核对频道'}
          </button>
          {!reconnect && (
            <button
              className="link"
              disabled={disabled || busy}
              onClick={() =>
                run(async () => {
                  if (
                    !(await approve('清除本次 ' + name(p) + ' 登录的专用浏览器资料？下次需要重新登录。'))
                  )
                    return
                  await api(path + 'pending', 'DELETE')
                  setProblem('')
                  await reload()
                })
              }
            >
              清除登录资料
            </button>
          )}
        </>
      )}
      {studio?.phase === 'error' && !onStart && (
        <small className="reason" role="alert">
          {studio.message}
        </small>
      )}
      {waiting && !onStart && <small>等待官网授权</small>}
      {problem && (
        <small className="reason" role="alert">
          {problem}
        </small>
      )}
      {!busy && notice}
    </>
  )
}
function Login({
  p,
  format,
  account,
  data,
  reload,
}: {
  p: Network
  format: Format
  account?: Connection
  data: Overview
  reload: () => Promise<void>
}) {
  const { busy, notice, run } = useTask()
  const path = 'direct/' + p + '/'
  const progress = p === 'youtube' ? data.youtubeLogin : p === 'x' ? data.xLogin : undefined
  if (
    account &&
    !account.needsLogin &&
    !(account.mode === 'browser' && progress?.reconnect && progress.generation === account.generation)
  )
    return (
      <div className="ws-between direct-ok">
        <span>
          <CheckCircle2 size={16} />
          已登录 · {account.identity.label}
        </span>
        <div className="ws-row">
          <DirectSignIn p={p} format={format} additional data={data} reload={reload} disabled={busy} />
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                await api(path + 'verify', 'POST', {
                  mode: account.mode,
                  generation: account.generation,
                })
                await reload()
              })
            }
          >
            检测连接
          </button>
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                if (await approve('断开此账号并移除本机授权？')) {
                  await api(path + account.mode + '?generation=' + account.generation, 'DELETE')
                  await reload()
                }
              })
            }
          >
            断开
          </button>
        </div>
        {progress && !progress.reconnect && progress.phase !== 'error' && (
          <small role="status">{progress.message}</small>
        )}
        {notice}
      </div>
    )
  return (
    <div className="ws-between direct-login">
      <div className="direct-login-copy">
        <b>
          {name(p)}
          {p === 'mastodon' ? ' · ' + data.instance : ''}
        </b>
        {p === 'x' && (!data.oauth.x || progress?.reconnect) && (
          <small role="status">
            {progress && progress.phase !== 'error'
              ? progress.message
              : progress?.canRetry
                ? '已保留专用窗口资料。可继续登录，或关闭窗口后重新核对账号。'
                : '在单独打开的 Chrome 或 Edge 登录 X。进入首页后关闭该窗口，系统会在后台核对 @用户名。'}
          </small>
        )}
        {p === 'youtube' && data.youtubeLogin?.reconnect && (
          <small>
            已保留频道 ·{' '}
            {
              data.connections.find((c) => c.network === 'youtube' && c.mode === 'browser')?.identity
                .label
            }
          </small>
        )}
        {p === 'youtube' &&
          (data.youtubeLogin?.reconnect || !data.oauth.youtube || useBrowser(p, format)) && (
            <small role="status">
              {data.youtubeLogin?.phase === 'waiting' || data.youtubeLogin?.phase === 'checking'
                ? data.youtubeLogin.message
                : data.youtubeLogin?.canRetry
                  ? '专用浏览器资料已保留。已登录可直接重新核对，或打开原窗口继续登录。'
                  : '在专用浏览器中登录 Google，进入 YouTube Studio 频道首页后关闭该窗口。随后会在后台核对频道。'}
            </small>
          )}
      </div>
      <DirectSignIn p={p} format={format} selected={account?.generation} data={data} reload={reload} />
    </div>
  )
}

function Attachments({
  p,
  d,
  browser,
  change,
}: {
  p: Network
  d: DirectDraft
  browser: boolean
  change: (d: Partial<DirectDraft>) => void
}) {
  const [progress, setProgress] = useState<Progress>()
  const m = mediaSpec(p, d.format, browser)
  const [url, setUrl] = useState(''),
    [kind, setKind] = useState(m.accept[0])
  const { busy, notice, run } = useTask()
  if (!m.max) return null
  const accept = m.accept
    .map((k) => (k === 'document' ? '.pdf' : k === 'video' ? '.mp4,.mov' : '.png,.jpg,.jpeg'))
    .join(',')
  async function upload(files: File[]) {
    if (files.length + d.assets.length > m.max) throw Error('超过附件数量限制')
    const assets = [...d.assets]
    for (const file of files) {
      const form = new FormData()
      form.set('file', file)
      const item = await uploadLocal<DirectAsset>(
        m.accept[0] === 'document' ? 'direct/document' : 'media',
        form,
        file.name,
        setProgress,
      )
      assets.push({ kind: item.kind, id: item.id, name: item.name })
    }
    change({ assets })
  }
  return (
    <div className="ws-stack direct-media">
      <div className="ws-between">
        <b>
          素材 · {d.assets.length} / {m.max}
        </b>
        <small>
          {m.min ? '必填' : '选填'} · {m.accept.map((k) => assetName[k]).join(' / ')}
        </small>
      </div>
      {m.source === 'url' ? (
        <>
          <small>素材地址需支持公开 HTTPS 访问</small>
          <div className="ws-row">
            {m.accept.length > 1 && (
              <select
                aria-label="链接素材类型"
                value={kind}
                onChange={(e) => setKind(e.target.value as AssetKind)}
              >
                {m.accept.map((k) => (
                  <option key={k} value={k}>
                    {assetName[k]}
                  </option>
                ))}
              </select>
            )}
            <input
              type="url"
              aria-label="素材地址"
              value={url}
              placeholder="https://…"
              onChange={(e) => setUrl(e.target.value)}
            />
            <button
              disabled={!url.trim() || d.assets.length >= m.max}
              onClick={() => {
                change({ assets: [...d.assets, { kind, url: url.trim() }] })
                setUrl('')
              }}
            >
              添加素材
            </button>
          </div>
        </>
      ) : (
        <input
          type="file"
          aria-label="上传直连素材"
          disabled={busy || d.assets.length >= m.max}
          multiple={m.max > 1}
          accept={accept}
          onChange={(e) => {
            const list = Array.from(e.target.files ?? [])
            e.target.value = ''
            void run(() => upload(list))
          }}
        />
      )}
      {progress && <UploadProgress {...progress} />}
      {d.assets.map((x, i) => (
        <div className="ws-between direct-attachment" key={i}>
          <span>
            {x.id && x.kind === 'photo' && <Photo id={x.id} />} {i + 1}. {assetName[x.kind]} ·{' '}
            {x.name || x.url || x.id}
          </span>
          <div className="ws-row">
            {i > 0 && (
              <button
                aria-label="上移素材"
                onClick={() => {
                  const a = [...d.assets]
                  a.splice(i - 1, 0, ...a.splice(i, 1))
                  change({ assets: a })
                }}
              >
                <ArrowUp size={13} />
              </button>
            )}
            <button
              aria-label="移除素材"
              onClick={() => change({ assets: d.assets.filter((_, j) => i !== j) })}
            >
              <Trash2 size={13} />
            </button>
          </div>
        </div>
      ))}
      {notice}
    </div>
  )
}

function Fields({
  p,
  d,
  set,
  account,
  browser,
}: {
  p: Network
  d: DirectDraft
  set: (v: Partial<DirectDraft>) => void
  account?: Connection
  browser: boolean
}) {
  const f = d.format,
    creator = account?.identity.creator
  function input(
    k: 'title' | 'board' | 'group' | 'start' | 'end' | 'link' | 'coupon' | 'coverUrl',
    label: string,
    type = 'text',
  ) {
    return (
      <label>
        {label}
        <input
          type={type}
          value={d[k] ?? ''}
          onChange={(e) => set({ [k]: e.target.value || undefined })}
        />
      </label>
    )
  }
  function choice(k: 'children' | 'ai', label: string) {
    return (
      <label>
        {label}
        <select
          value={d[k] === undefined ? '' : String(d[k])}
          onChange={(e) => set({ [k]: e.target.value ? e.target.value === 'true' : undefined })}
        >
          <option value="">请选择</option>
          <option value="true">是</option>
          <option value="false">否</option>
        </select>
      </label>
    )
  }
  function check(
    k: 'inbox' | 'comments' | 'duet' | 'stitch' | 'consent',
    label: string,
    disabled = false,
  ) {
    return (
      <label className="ws-check">
        <input
          type="checkbox"
          disabled={disabled}
          checked={!!d[k]}
          onChange={(e) => set({ [k]: e.target.checked })}
        />
        {label}
      </label>
    )
  }
  return (
    <>
      {f === 'group' && (
        <>
          {input('group', 'Facebook 群组数字 ID')}
          <p className="ws-alert">提交后需在官网确认身份、群组并发布。</p>
        </>
      )}
      {needsTitle(p, f) && input('title', '标题')}
      {f !== 'story' && (
        <label>
          {f === 'thread'
            ? '串帖正文 · 用独占一行的 --- 分隔每一条'
            : f === 'short' || (p === 'youtube' && f === 'video')
              ? '视频说明'
              : '正文'}
          <textarea rows={4} value={d.text} onChange={(e) => set({ text: e.target.value })} />
        </label>
      )}
      {f === 'thread' && (
        <small>
          {segments(d).length} 段 ·{' '}
          {segments(d)
            .map((t) => Array.from(t).length + ' 字')
            .join(' / ')}
        </small>
      )}
      {p === 'tiktok' && !browser && (
        <>
          {check('inbox', '仅送到 TikTok 收件箱，由本人完成发布')}
          {d.inbox && <small>收件箱模式仅传素材。请在 TikTok 中补充文案和声明。</small>}
        </>
      )}
      {((p === 'youtube' && needsTitle(p, f) && !browser) ||
        (p === 'tiktok' && !browser && !d.inbox)) && (
        <div className="ws-row">
          <label>
            可见范围
            <select
              value={d.privacy ?? ''}
              onChange={(e) => set({ privacy: e.target.value || undefined })}
            >
              <option value="">请明确选择</option>
              {p === 'youtube' ? (
                <>
                  <option value="private">私享</option>
                  <option value="unlisted">不公开列出</option>
                  <option value="public">公开</option>
                </>
              ) : (
                creator?.privacy_level_options.map((s) => <option key={s}>{s}</option>)
              )}
            </select>
          </label>
          {p === 'youtube' ? (
            choice('children', '面向儿童')
          ) : (
            <label>
              商业内容
              <select
                value={d.brand ?? ''}
                onChange={(e) => set({ brand: e.target.value as DirectDraft['brand'] })}
              >
                <option value="">请选择</option>
                <option value="none">非商业内容</option>
                <option value="self">推广自己的品牌</option>
                <option value="paid">付费品牌合作</option>
              </select>
            </label>
          )}
          {choice('ai', '含 AI 生成内容')}
        </div>
      )}
      {((p === 'instagram' && f !== 'story') || p === 'threads') && choice('ai', '含 AI 生成内容')}
      {p === 'tiktok' && (
        <>
          {!browser && !d.inbox && (
            <div className="ws-row">
              {creator ? (
                <>
                  {check('comments', '允许评论', creator.comment_disabled)}
                  {f === 'video' && (
                    <>
                      {check('duet', '允许合拍', creator.duet_disabled)}
                      {check('stitch', '允许拼接', creator.stitch_disabled)}
                      <small>最长 {creator.max_video_post_duration_sec} 秒</small>
                    </>
                  )}
                </>
              ) : (
                <small>尚未连接具备直发权限的账号</small>
              )}
            </div>
          )}
          {check('consent', '我授权将素材发送到 TikTok，已核实音乐使用权和商业内容披露要求')}
        </>
      )}
      {p === 'pinterest' && !browser && (
        <>
          {input('board', '画板数字 ID')}
          {d.assets.some((a) => a.kind === 'video') && input('coverUrl', '视频封面图 HTTPS 地址', 'url')}
        </>
      )}
      {(p === 'pinterest' || p === 'googlebusiness') &&
        input('link', f === 'offer' ? '优惠兑换链接' : '目标链接', 'url')}
      {(f === 'event' || f === 'offer') && (
        <div className="ws-row">
          {input('start', '门店当地开始时间', 'datetime-local')}
          {input('end', '门店当地结束时间', 'datetime-local')}
          {f === 'offer' && input('coupon', '优惠码')}
        </div>
      )}
    </>
  )
}
function History({ list, reload }: { list: DirectResult[]; reload: () => Promise<void> }) {
  const { busy, notice, run } = useTask()
  return (
    <section className="ws-stack direct-history">
      <div className="ws-between">
        <h3>直连发布记录</h3>
        <button onClick={() => void reload()}>刷新记录</button>
      </div>
      {notice}
      {list.length === 0 && <small>暂无直连记录</small>}
      {list.map((r) => (
        <div className="ws-line" key={r.id}>
          <div className="ws-between">
            <b>
              {name(r.network)} · {formatName(r.network, r.format)} · {r.label}
            </b>
            <span className="ws-pill">{states[r.state]}</span>
          </div>
          <p>{r.message}</p>
          <small>
            {when(r.updated)} {r.ids.length > 0 && ' · ' + r.ids.join(' / ')}
          </small>
          <div className="ws-row">
            {r.network === 'x' && r.format === 'thread' && r.ids.length > 1
              ? r.ids
                  .filter((id) => /^\d+$/.test(id))
                  .map((id, index) => (
                    <a key={id} href={'https://x.com/i/status/' + id} target="_blank" rel="noreferrer">
                      串帖第 {index + 1} 条 ↗
                    </a>
                  ))
              : r.url && (
                  <a href={r.url} target="_blank" rel="noreferrer">
                    查看作品 ↗
                  </a>
                )}
            {['tiktok', 'youtube', 'googlebusiness'].includes(r.network) &&
              r.ids.length > 0 &&
              ['pending', 'drafted', 'unknown'].includes(r.state) && (
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await api('direct/results/' + r.id + '/sync', 'POST')
                      await reload()
                    })
                  }
                >
                  查询平台回执
                </button>
              )}
            {['manual', 'unknown', 'partial'].includes(r.state) && (
              <button
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const url = await askText('请粘贴已人工核实的作品链接')
                    if (url) {
                      await api('direct/results/' + r.id + '/proof', 'POST', { url })
                      await reload()
                    }
                  })
                }
              >
                补录作品链接
              </button>
            )}
          </div>
        </div>
      ))}
    </section>
  )
}
type Item = { p: Network; d: DirectDraft; generation: string; key: string; label: string }
export function DirectPanel({
  initial,
  draft,
  media,
  close,
  history = false,
}: {
  initial: Network
  draft: Draft
  media: Media[]
  close: () => void
  history?: boolean
}) {
  const [p, pick] = useState(initial)
  const [d, edit] = useState(() =>
    fresh(initial === 'youtube' ? youtubeFormat(draft) : formats[initial][0]),
  )
  const [batch, stage] = useState<Item[]>([])
  const [tab, show] = useState(history)
  const [message, notify] = useState('')
  const { busy, notice, run } = useTask()
  const { data, error, reload } = useData<Overview>('direct', emptyDirect, 2500)
  const [chosen, choose] = useState<Record<string, string>>({})
  const f = d.format
  const options = data.connections.filter(
    (c) => c.network === p && (c.mode === 'browser' || !useBrowser(p, f)),
  )
  const lane = p + (useBrowser(p, f) ? '/browser' : '/any')
  const fallback = directAccount(p, f, data.connections) ?? options[0]
  const generation = chosen[lane] ?? (options.length === 1 ? fallback?.generation : undefined)
  const account = options.find((a) => a.generation === generation)
  const browser = account ? account.mode === 'browser' : loginMethod(p, f, data.oauth) === 'browser'
  useEffect(() => {
    if (generation && !chosen[lane]) choose((previous) => ({ ...previous, [lane]: generation }))
    if (!options.length && chosen[lane] && !d.text && !d.title && !d.assets.length && !batch.length)
      choose((previous) => {
        const next = { ...previous }
        delete next[lane]
        return next
      })
  }, [generation, lane, options.length, d, batch])
  function selectAccount(next: string) {
    choose((prev) => ({ ...prev, [lane]: next }))
    nonce.current = crypto.randomUUID()
    notify('')
  }
  const blocked = data.backgroundOnly && browser && p !== 'substack'
  const nonce = useRef(crypto.randomUUID())
  const stash = useRef(
    new Map<string, { draft: DirectDraft; key: ReturnType<typeof crypto.randomUUID> }>(),
  )
  const active = useRef(p + '/' + f)
  function switchTo(network: Network, format: Format) {
    const key = network + '/' + format
    if (key === active.current) return
    stash.current.set(active.current, { draft: d, key: nonce.current })
    active.current = key
    const prev = stash.current.get(key)
    nonce.current = prev?.key ?? crypto.randomUUID()
    pick(network)
    edit(prev?.draft ?? fresh(format))
    notify('')
  }
  function set(part: Partial<DirectDraft>) {
    const key = p + '/' + f
    if (active.current !== key) {
      const old = stash.current.get(key)
      if (old) stash.current.set(key, { draft: { ...old.draft, ...part }, key: crypto.randomUUID() })
      return
    }
    nonce.current = crypto.randomUUID()
    notify('')
    edit((old) => ({ ...old, ...part }))
  }
  function load() {
    const src = site(p).kinds.includes(draft.kind) ? resolved(draft, p) : draft,
      spec = mediaSpec(p, f, browser)
    const a = src.media
      .map((id) => media.find((m) => m.id === id))
      .filter((m): m is Media => !!m && spec.accept.includes(m.kind))
    set({
      title: needsTitle(p, f) ? src.title : undefined,
      text:
        f === 'story'
          ? ''
          : [needsTitle(p, f) ? '' : src.title, src.body, ...src.tags.map((t) => '#' + t)]
              .filter(Boolean)
              .join('\n'),
      assets: spec.source === 'local' ? a.map((m) => ({ id: m.id, kind: m.kind, name: m.name })) : [],
    })
    if (spec.source === 'url' && src.media.length) notify('文案已导入，缺少 HTTPS 素材地址')
  }
  async function checked(item: Item) {
    const r = await api<{ generation?: string }>(
      'direct/' + item.p + '/check?generation=' + item.generation,
      'POST',
      bodyOf(item.d),
    )
    if (!r.generation || r.generation !== item.generation)
      throw Error('请重新核对 ' + name(item.p) + ' 的直连账号')
  }
  function current(): Item {
    if (!account || account.needsLogin) throw Error('请先连接账号')
    return {
      p,
      d,
      label: account.identity.label,
      generation: account.generation,
      key: nonce.current + '-' + account.generation,
    }
  }
  async function send(items: Item[], confirmXWebPost = false) {
    if (
      data.backgroundOnly &&
      !confirmXWebPost &&
      items.some(
        (i) =>
          i.p !== 'substack' &&
          data.connections.find((c) => c.generation === i.generation)?.mode === 'browser',
      )
    )
      throw Error('本批次含有需要页内确认的投稿，请移除这些账号或关闭「仅自动提交」。')
    if (confirmXWebPost && (items.length !== 1 || items[0].p !== 'x' || !browser))
      throw Error('仅支持 X 官网单稿发布')
    for (const item of items) await checked(item)
    if (
      !(await approve(
        (confirmXWebPost
          ? '确认用当前 X 账号在官网立即发布这份稿件？使用网站脚本可能导致账号被暂停。\n'
          : '确认将以下稿件发送至对应平台？\n') +
          items
            .map(
              (i) =>
                name(i.p) +
                ' · ' +
                i.label +
                ' · ' +
                formatName(i.p, i.d.format) +
                (i.d.inbox ? '（收件箱）' : '') +
                '\n' +
                (confirmXWebPost ? i.d.text : (i.d.title || i.d.text).slice(0, 80)) +
                ' · ' +
                i.d.assets.length +
                ' 个素材',
            )
            .join('\n\n'),
      ))
    )
      return
    for (const item of items) {
      await api(
        'direct/' + item.p + '/publish',
        'POST',
        {
          generation: item.generation,
          draft: bodyOf(item.d),
          ...(confirmXWebPost ? { confirmXWebPost: true } : {}),
        },
        item.key,
      )
      stage((prev) => prev.filter((x) => x.key !== item.key))
    }
    await reload()
    show(true)
  }
  if (error && !data.instance && location.port === '17321') {
    return (
      <Panel title="海外直连" close={close}>
        <div className="direct ws-stack">
          <h3>海外直连服务不可用</h3>
          <p>备用服务的数据独立保存，发布将实际提交。</p>
          <a
            className="ws-cta direct-preview-link"
            href={'http://127.0.0.1:17322/#direct/' + p}
            target="_blank"
            rel="noreferrer"
          >
            切换至备用服务 · {name(p)} ↗
          </a>
        </div>
      </Panel>
    )
  }
  return (
    <Panel
      title="海外直连"
      close={async () => {
        if (!batch.length || (await approve('离开将清除尚未提交的直连批次，确认关闭？'))) close()
      }}
    >
      <div className="direct ws-stack">
        <div className="ws-between">
          <div className="ws-row">
            <button className={!tab ? 'ws-selected' : ''} onClick={() => show(false)}>
              账号与投稿
            </button>
            <button className={tab ? 'ws-selected' : ''} onClick={() => show(true)}>
              直连记录
            </button>
          </div>
        </div>
        {error}
        <EditorReviews items={data.editors} refresh={reload}/>
        {tab ? (
          <History list={data.results} reload={reload} />
        ) : (
          <>
            <div className="direct-layout">
              <div className="direct-grid">
                <h3>选择平台</h3>
                {networks.map((id) => (
                  <button
                    key={id}
                    disabled={busy}
                    className={p === id ? 'ws-selected' : ''}
                    aria-pressed={p === id}
                    onClick={() => {
                      if (id === p) return
                      switchTo(id, id === 'youtube' ? youtubeFormat(draft) : formats[id][0])
                    }}
                  >
                    <img src={'/icons/' + site(id).icon} alt="" />
                    {name(id)}
                    {data.connections.some((a) => a.network === id && !a.needsLogin) && (
                      <CheckCircle2 size={13} />
                    )}
                  </button>
                ))}
              </div>
              <section className="direct-editor ws-stack">
                <div className="ws-row">
                  <Globe2 size={18} />
                  <h3>{name(p)}</h3>
                  <select
                    disabled={busy}
                    aria-label="直连内容类型"
                    value={f}
                    onChange={(e) => switchTo(p, e.target.value as Format)}
                  >
                    {formats[p].map((t) => (
                      <option key={t} value={t}>
                        {formatName(p, t)}
                      </option>
                    ))}
                  </select>
                  <button onClick={load}>从当前稿件导入</button>
                </div>
                {(options.length > 1 || (!account && options.length > 0)) && (
                  <label>
                    发布身份
                    <select
                      aria-label="发布身份"
                      value={account?.generation ?? ''}
                      disabled={busy}
                      onChange={(e) => selectAccount(e.target.value)}
                    >
                      {!account && (
                        <option value="" disabled>
                          请选择账号，确认后才可提交
                        </option>
                      )}
                      {options.map((c) => (
                        <option key={c.generation} value={c.generation}>
                          {c.identity.label} · {c.mode === 'api' ? '官方授权' : '网页登录'}
                          {c.needsLogin ? ' · 需重连' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {(!options.length || account) && (
                  <Login
                    key={p + (account?.generation ?? '')}
                    p={p}
                    account={account}
                    data={data}
                    format={f}
                    reload={reload}
                  />
                )}
                {blocked && p !== 'x' ? (
                  <p className="ws-alert">
                    已开启「仅自动提交」。此通道需要页内确认，仍可编辑和预检。请在平台账号页调整设置。
                  </p>
                ) : (
                  account &&
                  !account.needsLogin && (
                    <small className="run-mode">
                      {!browser || p === 'substack'
                        ? '后台提交 · 结果显示在直连记录'
                        : p === 'x'
                          ? blocked ? '仅自动提交已开启 · 可直接发到 X，页内填稿已停用' : '后台直连 · 可直接提交，也可在工作台里核对后发布'
                          : '后台填稿 · 在工作台中核对并确认发布'}
                    </small>
                  )
                )}
                {p === 'youtube' && (
                  <small>
                    {f === 'short'
                      ? 'Shorts 需为竖屏或方形，最长 3 分钟。'
                      : f === 'video'
                        ? '普通视频支持横屏和长视频。最终分类由 YouTube 决定。'
                        : f === 'photo'
                          ? '社区图片帖 · 1 至 10 张 JPG 或 PNG，每张不超过 16 MB。'
                          : '社区文字帖 · 使用已登录的 YouTube 频道。'}
                    {browser && needsTitle(p, f) && '请在 Studio 设置受众、可见性和内容声明。'}
                  </small>
                )}
                {instructions[p] && (!browser || p === 'substack') && <small>{instructions[p]}</small>}
                {browser && p === 'x' && (
                  <small>
                    直接在 X 官网核对并发布，登录资料保存在本机。
                    {f === 'thread' ? '每段用单独一行的 --- 分隔。' : ''}原帖链接会显示在直连记录中。
                  </small>
                )}
                {browser && p !== 'x' && p !== 'substack' && f !== 'group' && (
                  <small>请在「待你确认」中操作官网编辑器，无需切换窗口。</small>
                )}
                <fieldset className="ws-stack" disabled={busy}>
                  <Fields p={p} d={d} set={set} account={account} browser={browser} />
                  <Attachments key={p + f + browser} p={p} d={d} change={set} browser={browser} />
                </fieldset>
                {message && <p className="ws-banner">{message}</p>}
                {notice}
                <div className="ws-between">
                  <button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        notify('')
                        const check = await api<{ connected: boolean }>(
                          'direct/' +
                            p +
                            '/check' +
                            (account ? '?generation=' + account.generation : ''),
                          'POST',
                          bodyOf(d),
                        )
                        notify(check.connected ? '格式校验通过' : '格式校验通过 · 账号未连接')
                      })
                    }
                  >
                    本机预检
                  </button>
                  <div className="ws-row">
                    {!(p === 'x' && browser) && (
                      <button
                        disabled={busy || !account || account.needsLogin || blocked}
                        onClick={() =>
                          run(async () => {
                            const item = current()
                            await checked(item)
                            stage([...batch.filter((x) => x.generation !== item.generation), item])
                            notify('已加入批次，同一账号只保留最后加入的稿件。')
                          })
                        }
                      >
                        <Plus size={15} />
                        加入批次
                      </button>
                    )}
                    {p === 'x' && browser && (
                      <button
                        disabled={busy || !account || account.needsLogin}
                        onClick={() => run(() => send([current()], true))}
                      >
                        确认后直接发到 X
                      </button>
                    )}
                    <button
                      className="ws-cta"
                      disabled={busy || !account || account.needsLogin || blocked}
                      onClick={() => run(() => send([current()]))}
                    >
                      <Send size={15} />
                      {f === 'group'
                        ? '后台填稿到群组'
                        : browser && p === 'x'
                          ? '页内核对 X 稿件'
                          : browser && p !== 'substack'
                            ? '后台填稿并核对'
                            : d.inbox
                              ? '送至收件箱'
                              : '提交当前稿件'}
                    </button>
                  </div>
                </div>
              </section>
            </div>
            {batch.length > 0 && (
              <section className="ws-box ws-stack">
                <b>待提交批次 · {batch.length} 个账号</b>
                {batch.map((item) => (
                  <div className="ws-between" key={item.key}>
                    <span>
                      {name(item.p)} · {item.label} · {formatName(item.p, item.d.format)}
                    </span>
                    <button onClick={() => stage(batch.filter((x) => x !== item))}>移除</button>
                  </div>
                ))}
                <button className="ws-cta" disabled={busy} onClick={() => run(() => send(batch))}>
                  确认并批量提交
                </button>
              </section>
            )}
          </>
        )}
      </div>
    </Panel>
  )
}
