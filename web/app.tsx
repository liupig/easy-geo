import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Video,
  Images,
  FileText,
  MessageSquareText,
  CloudUpload,
  Send,
  Check,
  X,
  ArrowUpRight,
  RefreshCw,
  LoaderCircle,
  History,
  Unplug,
  SquarePen,
  Save,
  Trash2,
  Layers3,
  Terminal,
  Info,
  UsersRound,
  ShieldCheck,
  ChevronRight,
  FileVideo,
  FileImage,
  Copy,
  Inbox,
  Hash,
  RotateCw,
  Sparkles,
} from 'lucide-react'
import {
  active,
  blank,
  catalog,
  categories,
  biliDeclarations,
  biliCategories,
  issues,
  kinds,
  site,
  status,
  supports,
  resolved,
  type Account,
  type Draft,
  type Job,
  type Kind,
  type Media,
  type Platform,
} from '../src/shared.ts'
import './app.css'
import { Writer, setCategory } from './Writer.tsx'

const sections = [
  ['内容发布', SquarePen],
  ['平台账号', UsersRound],
  ['发布记录', History],
] as const
const tabs = { video: Video, photo: Images, article: FileText, post: MessageSquareText }
const states = { offline: '未登录', connected: '已登录', expired: '登录过期', opening: '等待登录' }
const time = (ms: number) => new Date(ms).toLocaleString('zh-CN', { hour12: false })
const base = 'http://127.0.0.1:17321/api'
const sizes = (n: number) =>
  n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1024).toFixed(1) + ' KB'
async function api<T>(url: string, method = 'GET', body?: unknown, key?: string): Promise<T> {
  const headers: Record<string, string> = { 'X-Easy-Geo': 'web' }
  if (key) headers['Idempotency-Key'] = key
  const file = body instanceof FormData
  if (body && !file) headers['Content-Type'] = 'application/json'
  const res = await fetch('/api/' + url, {
    method,
    headers,
    body: file ? body : body ? JSON.stringify(body) : undefined,
  })
  const out = await res.json()
  if (!res.ok) throw new Error(out.error || '请求失败')
  return out
}
function Brand({ id }: { id: Platform }) {
  return (
    <span className={'brand ' + id}>
      <img src={'/icons/' + site(id).icon} alt="" />
    </span>
  )
}
function selectedDraft(d: Draft, platforms: Platform[]) {
  const variants = { ...d.variants }
  for (const id of d.platforms) if (!platforms.includes(id)) delete variants[id]
  return { ...d, platforms, variants }
}
function jobName(d: Draft) {
  const first = resolved(d, d.platforms[0])
  return first.title || first.body.slice(0, 55)
}
function App() {
  const [writing, setWriting] = useState(false)
  const [page, setPage] = useState(0),
    [online, setOnline] = useState(false)
  const [accounts, setAccounts] = useState<Account[]>([])
  const [jobs, setJobs] = useState<Job[]>([])
  const [docs, setDocs] = useState(false),
    [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(''),
    [loading, setLoading] = useState(true)
  const [kind, changeKind] = useState<Kind>('video')
  const [drafts, setDrafts] = useState<Record<Kind, Draft>>({
    video: blank('video'),
    photo: blank('photo'),
    article: blank('article'),
    post: blank('post'),
  })
  const [media, setMedia] = useState<Media[]>([])
  const [drag, setDrag] = useState(false),
    [limit, setLimit] = useState(20)
  const timer = useRef<number>(0),
    input = useRef<HTMLInputElement>(null)
  const [tags, setTags] = useState<Partial<Record<Kind, string>>>({})
  const d = drafts[kind],
    selected = d.platforms,
    video = kind === 'video',
    photo = kind === 'photo',
    article = kind === 'article'
  const filtered = catalog.filter((p) => supports(p.id, kind))
  const account = (id: Platform) => accounts.find((a) => a.id === id)
  const ready = filtered.filter((p) => account(p.id)?.state === 'connected').map((p) => p.id)
  const tagText = tags[kind] ?? d.tags.join('，')
  const independent = selected.filter((id) => d.variants?.[id])
  const sharedTitle = selected.filter((id) => d.variants?.[id]?.title === undefined)
  const sharedTags = selected.filter((id) => d.variants?.[id]?.tags === undefined)
  const maxTags = video && sharedTags.length === 1 && sharedTags[0] === 'bilibili' ? 10 : 5
  const update = (part: Partial<Draft>) =>
    setDrafts((ds) => {
      const current = ds[kind]
      const next = part.platforms ? selectedDraft(current, part.platforms) : current
      return { ...ds, [kind]: { ...next, ...part } }
    })
  const toast = (s: string) => {
    setMessage(s)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setMessage(''), 4200)
  }
  async function refresh() {
    const [data, list] = await Promise.all([
      api<{ accounts: Account[] }>('platforms'),
      api<Job[]>('jobs?limit=' + limit),
    ])
    setAccounts(data.accounts)
    setJobs(list)
    setOnline(true)
  }
  useEffect(() => {
    let stop = false
    async function poll() {
      try {
        await refresh()
      } catch {
        if (!stop) setOnline(false)
      }
    }
    void poll()
    const id = setInterval(poll, 3000)
    return () => {
      stop = true
      clearInterval(id)
    }
  }, [limit])
  useEffect(() => {
    api<{ drafts: Draft[]; media: Media[] }>('drafts')
      .then((data) => {
        setDrafts((ds) => ({ ...ds, ...Object.fromEntries(data.drafts.map((x) => [x.kind, x])) }))
        setMedia(data.media)
      })
      .catch(() => toast('草稿未能载入，请刷新页面'))
      .finally(() => setLoading(false))
  }, [])
  async function run(task: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    try {
      await task()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const login = (id: Platform) =>
    run(async () => {
      const data = await api<{ accounts: Account[] }>('platforms/' + id + '/login', 'POST')
      setAccounts(data.accounts)
      toast('请在新窗口登录' + site(id).name + '，验证通过后窗口会自动关闭')
    })
  const verify = (id: Platform) =>
    run(async () => {
      toast('正在打开创作页检测登录状态…')
      const a = await api<Account>('platforms/' + id + '/verify', 'POST')
      await refresh()
      toast(a.state === 'connected' ? site(id).name + ' 创作页可访问' : a.message)
    })
  const logout = (id: Platform) =>
    run(async () => {
      if (!confirm('断开' + site(id).name + '？将移除本机保存的登录状态。')) return
      await api('platforms/' + id, 'DELETE')
      setDrafts(
        (ds) =>
          Object.fromEntries(
            Object.values(ds).map((x) => [
              x.kind,
              selectedDraft(
                x,
                x.platforms.filter((k) => k !== id),
              ),
            ]),
          ) as Record<Kind, Draft>,
      )
      await refresh()
    })
  const save = () =>
    run(async () => {
      await api('drafts', 'PUT', d)
      toast('已保存' + kinds[kind] + '草稿到本机')
    })
  const clear = () =>
    run(async () => {
      if (!confirm('确定清空当前' + kinds[kind] + '及本地草稿？')) return
      const empty = blank(kind)
      await api('drafts', 'PUT', empty)
      update(empty)
      setTags({ ...tags, [kind]: '' })
      toast('已清空')
    })
  const upload = (files: FileList) =>
    run(async () => {
      const list = Array.from(files)
      if (!list.length) return
      if ((video && list.length > 1) || (photo && list.length + d.media.length > 9))
        throw Error(video ? '每次选择一个视频' : '最多上传 9 张图片')
      if (list.some((f) => !(video ? /\.(mp4|mov)$/i : /\.(jpg|jpeg|png)$/i).test(f.name)))
        throw Error('素材格式不匹配')
      if (list.some((f) => f.size > (video ? 2048 : 20) * 1024 ** 2)) throw Error('素材超过大小限制')
      const ids = video ? [] : [...d.media]
      for (const file of list) {
        const body = new FormData()
        body.append('file', file)
        const m = await api<Media>('media', 'POST', body)
        ids.push(m.id)
        setMedia((prev) => [...prev, m])
        update({ media: [...ids] })
      }
    })
  const publish = () =>
    run(async () => {
      const errors = issues(d, accounts, media)
      if (errors.length) throw Error(errors[0])
      const json = Array.from(
        new Uint8Array(
          await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(d))),
        ),
      ).join('-')
      const prior = JSON.parse(sessionStorage.getItem('submission') || 'null')
      const key = prior?.json === json ? prior.key : crypto.randomUUID()
      sessionStorage.setItem('submission', JSON.stringify({ json, key }))
      const job = await api<Job>('jobs', 'POST', d, key)
      setJobs((prev) => [job, ...prev.filter((j) => j.id !== job.id)])
      setPage(2)
      toast('已加入发布队列，可在这里查看每个平台的进度')
      await refresh()
    })
  function toggle(id: Platform) {
    update({ platforms: selected.includes(id) ? selected.filter((p) => p !== id) : [...selected, id] })
  }
  const selectAll = () => update({ platforms: ready.every((p) => selected.includes(p)) ? [] : ready })
  function accountRow(id: Platform, manage = false) {
    const a = account(id),
      state = a?.state ?? 'offline',
      on = state === 'connected',
      opening = state === 'opening',
      checked = selected.includes(id)
    const info = (
      <>
        <Brand id={id} />
        <span className="name">
          {site(id).name}
          {manage && (
            <small>
              {site(id)
                .kinds.map((k) => kinds[k])
                .join(' · ')}
            </small>
          )}
        </span>
      </>
    )
    if (on && !manage)
      return (
        <button
          type="button"
          key={id}
          className={'platform pick ' + (checked ? 'chosen' : '')}
          aria-pressed={checked}
          onClick={() => toggle(id)}
        >
          {info}
          <span className="push ok">
            {checked && d.variants?.[id] ? <span className="writer-pill">独立文案</span> : '已登录'}
          </span>
          <span className="check">{checked && <Check size={14} />}</span>
        </button>
      )
    return (
      <div key={id} className={'platform ' + (manage ? 'manage' : '')}>
        {info}
        <div className="push state">
          <span className={'dot ' + state} />
          {states[state]}
        </div>
        {opening ? (
          <LoaderCircle size={17} className="spin" />
        ) : on ? (
          <>
            <button disabled={busy} className="link" onClick={() => verify(id)}>
              检测登录
            </button>
            <button disabled={busy} className="link muted" onClick={() => logout(id)}>
              <Unplug size={15} />
              断开
            </button>
          </>
        ) : (
          <button disabled={busy || !online} className="link login" onClick={() => login(id)}>
            去登录
            <ArrowUpRight size={14} />
          </button>
        )}
        {!manage && checked && (
          <button className="link" onClick={() => toggle(id)}>
            移除选择
          </button>
        )}
        {a?.message && !opening && <small className="reason">{a.message}</small>}
      </div>
    )
  }

  return (
    <>
      <header>
        <div className="bar">
          <button className="logo" onClick={() => setPage(0)}>
            <img src="/logo.svg" alt="" />
            Easy GEO
          </button>
          <nav>
            {sections.map(([text, Icon], i) => (
              <button key={i} className={page === i ? 'current' : ''} onClick={() => setPage(i)}>
                <Icon size={17} />
                {text}
              </button>
            ))}
          </nav>
          <div className="extras">
            <span className="service">
              <i className={'dot ' + (online ? 'connected' : 'expired')} />
              {online ? '本地服务在线' : '服务未连接'}
            </span>
            <button className="docs" onClick={() => setDocs(true)}>
              <Terminal size={17} />
              AI / API
            </button>
          </div>
        </div>
      </header>
      <main>
        <div className="heading">
          <div>
            <h1>{['新建发布', '平台账号', '发布记录'][page]}</h1>
            <p>
              {page === 0
                ? '编辑一次内容，发布到多个平台。'
                : page === 1
                  ? '在平台官方窗口登录，登录状态加密保存在这台电脑上。'
                  : '按平台查看进度。只有确认未提交的任务可以单独重试。'}
            </p>
          </div>
          {page === 0 ? (
            <div className="actions">
              <button className="secondary subtle" disabled={busy || loading} onClick={clear}>
                <Trash2 />
                清空
              </button>
              <button className="secondary" disabled={busy || loading} onClick={save}>
                <Save />
                保存草稿
              </button>
            </div>
          ) : (
            <button
              className="secondary"
              onClick={() =>
                run(async () => {
                  await refresh()
                  toast('已更新')
                })
              }
            >
              <RefreshCw />
              刷新
            </button>
          )}
        </div>
        {page === 0 && (
          <div className="layout">
            <section className="card compose">
              <div className="types">
                {(Object.keys(tabs) as Kind[]).map((k) => {
                  const Icon = tabs[k]
                  return (
                    <button
                      key={k}
                      className={k === kind ? 'selected' : ''}
                      onClick={() => changeKind(k)}
                      disabled={busy}
                    >
                      <Icon size={19} />
                      {kinds[k]}
                    </button>
                  )
                })}
              </div>
              <fieldset disabled={busy || loading}>
                {independent.length > 0 && (
                  <button className="writer-notice" onClick={() => setWriting(true)}>
                    <Sparkles size={17} />
                    {independent.length} 个平台使用独立文案 · 查看和编辑
                    <small>共用稿的修改只影响各平台尚未单独填写的字段。</small>
                  </button>
                )}
                {(video || photo) && (
                  <>
                    <input
                      type="file"
                      hidden
                      ref={input}
                      multiple={photo}
                      accept={video ? '.mp4,.mov' : '.jpg,.jpeg,.png'}
                      onChange={(e: ChangeEvent<HTMLInputElement>) => {
                        if (e.target.files) void upload(e.target.files)
                        e.target.value = ''
                      }}
                    />
                    {d.media.length < (video ? 1 : 9) && (
                      <button
                        className={'drop ' + (drag ? 'over' : '') + (d.media.length ? ' compact' : '')}
                        onClick={() => input.current?.click()}
                        onDragOver={(e) => {
                          e.preventDefault()
                          setDrag(true)
                        }}
                        onDragLeave={() => setDrag(false)}
                        onDrop={(e) => {
                          e.preventDefault()
                          setDrag(false)
                          void upload(e.dataTransfer.files)
                        }}
                      >
                        <span className="cloud">
                          <CloudUpload size={29} strokeWidth={1.8} />
                        </span>
                        <strong>
                          <em>点击上传{video ? '视频' : '图片'}</em> 或拖拽文件到这里
                        </strong>
                        <small>
                          {video
                            ? '支持 MP4、MOV 格式，单个文件不超过 2 GB'
                            : '支持 JPG、PNG 格式，最多 9 张，每张不超过 20 MB'}
                        </small>
                      </button>
                    )}
                    {d.media.map((id) => {
                      const m = media.find((x) => x.id === id)
                      return (
                        <div className="file" key={id}>
                          {video ? <FileVideo /> : <FileImage />}
                          <span>{m?.name ?? '素材不可用'}</span>
                          <small>{m && sizes(m.size)}</small>
                          <button
                            title="移除"
                            onClick={() => update({ media: d.media.filter((x) => x !== id) })}
                          >
                            <X size={16} />
                          </button>
                        </div>
                      )
                    })}
                  </>
                )}
                {kind !== 'post' && (
                  <label>
                    {video ? '视频标题' : photo ? '图文标题' : '文章标题'}
                    {(!selected.length || sharedTitle.length > 0) && <b>*</b>}
                    <div className="input">
                      <input
                        value={d.title}
                        placeholder="输入一个清晰、有吸引力的标题"
                        maxLength={100}
                        onChange={(e) => update({ title: e.target.value })}
                      />
                      <small>
                        {Array.from(d.title).length} /{' '}
                        {sharedTitle.includes('xiaohongshu')
                          ? 20
                          : sharedTitle.includes('douyin')
                            ? 30
                            : video && sharedTitle.includes('bilibili')
                              ? 80
                              : 100}
                      </small>
                    </div>
                  </label>
                )}
                <label>
                  {video ? '视频描述' : article ? '文章正文' : photo ? '图文正文' : '动态内容'}
                  {!video &&
                    (!selected.length ||
                      selected.some((id) => d.variants?.[id]?.body === undefined)) && <b>*</b>}
                  <div className="input body">
                    <textarea
                      className={article || kind === 'post' ? 'long' : ''}
                      value={d.body}
                      maxLength={100000}
                      placeholder={
                        video
                          ? '介绍一下视频内容…'
                          : article
                            ? '输入文章正文，CSDN 和掘金可使用 Markdown…'
                            : '分享你的想法…'
                      }
                      onChange={(e) => update({ body: e.target.value })}
                    />
                    <small>{Array.from(d.body).length} 字</small>
                  </div>
                </label>
                <label>
                  {article ? '文章标签' : '话题标签'}
                  <div className="input">
                    <Hash size={16} />
                    <input
                      placeholder={'多个标签用逗号分隔，最多 ' + maxTags + ' 个'}
                      value={tagText}
                      onChange={(e) => {
                        const val = e.target.value
                        setTags({ ...tags, [kind]: val })
                        update({
                          tags: val
                            .split(/[,，]/)
                            .map((t) => t.trim().replace(/^#/, ''))
                            .filter(Boolean),
                        })
                      }}
                    />
                    <small>
                      {d.tags.length} / {maxTags}
                    </small>
                  </div>
                </label>
                {selected.includes('juejin') && (
                  <label>
                    掘金分类
                    <select
                      value={resolved(d, 'juejin').category}
                      onChange={(e) => update(setCategory(d, 'juejin', e.target.value))}
                    >
                      <option value="">请选择分类</option>
                      {categories.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                )}
                {video && selected.includes('bilibili') && (
                  <>
                    <label>
                      B 站创作声明<b>*</b>
                      <select
                        value={d.biliDeclaration ?? ''}
                        onChange={(e) => update({ biliDeclaration: e.target.value })}
                      >
                        <option value="">请按视频实际情况选择</option>
                        {biliDeclarations.map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      B 站分区
                      <select
                        value={resolved(d, 'bilibili').biliCategory ?? ''}
                        onChange={(e) => update(setCategory(d, 'bilibili', e.target.value))}
                      >
                        <option value="">使用平台推荐分区</option>
                        {biliCategories.map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
                {selected.includes('csdn') && (
                  <label className="rights">
                    <input
                      type="checkbox"
                      checked={d.original}
                      onChange={(e) => update({ original: e.target.checked })}
                    />
                    我确认此内容为本人原创，已填写投稿标签
                  </label>
                )}
              </fieldset>
            </section>
            <aside>
              <section className="card targets">
                <div className="section-title">
                  <h2>
                    发布平台 <span>{selected.length}</span>
                  </h2>
                  <button
                    title="刷新账号"
                    onClick={() =>
                      run(async () => {
                        await refresh()
                        toast('已刷新账号列表')
                      })
                    }
                  >
                    <RefreshCw size={16} />
                  </button>
                </div>
                <div className="select">
                  <span>
                    可发布{kinds[kind]}的 {filtered.length} 个平台
                  </span>
                  <button disabled={!ready.length} onClick={selectAll}>
                    {ready.length && ready.every((p) => selected.includes(p))
                      ? '取消全选'
                      : '全选已登录'}
                  </button>
                </div>
                <div className="rows">{filtered.map((p) => accountRow(p.id))}</div>
                <button
                  className="writer-open"
                  disabled={busy || loading}
                  onClick={() => (selected.length ? setWriting(true) : toast('请先选择要写稿的平台'))}
                >
                  <Sparkles size={17} />
                  AI 分平台写稿
                </button>
                <div className="security">
                  <ShieldCheck size={16} />
                  登录状态在本机加密保存，过期后需重新登录
                </div>
                <div className="publish">
                  <button
                    className="primary"
                    disabled={!selected.length || busy || loading || !online}
                    onClick={publish}
                  >
                    {busy ? <LoaderCircle className="spin" /> : <Send size={18} />}一键发布
                    {selected.length ? '到 ' + selected.length + ' 个平台' : ''}
                  </button>
                  <small>将直接提交到所选平台，公开时间取决于审核</small>
                </div>
              </section>
              <button className="connect" onClick={() => setPage(1)}>
                <span>
                  <Layers3 size={19} />
                </span>
                <div>
                  管理全部账号
                  <small>
                    已登录 {accounts.filter((x) => x.state === 'connected').length} / {catalog.length}{' '}
                    个平台
                  </small>
                </div>
                <ChevronRight size={17} />
              </button>
            </aside>
          </div>
        )}
        {page === 1 && (
          <section className="accounts">{catalog.map((p) => accountRow(p.id, true))}</section>
        )}
        {page === 2 && (
          <div className="history">
            {!jobs.length && (
              <section className="card empty">
                <Inbox size={42} />
                <h2>还没有发布记录</h2>
                <button className="link" onClick={() => setPage(0)}>
                  创建第一条内容
                  <ChevronRight size={16} />
                </button>
              </section>
            )}
            {jobs.map((job) => (
              <section className="card job" key={job.id}>
                <div className="section-title">
                  <h2>
                    <em>{kinds[job.draft.kind]}</em>
                    {jobName(job.draft)}
                  </h2>
                  {job.deliveries.some((x) => x.state === 'queued') && (
                    <button
                      className="link"
                      onClick={() =>
                        run(async () => {
                          await api('jobs/' + job.id + '/cancel', 'POST')
                          await refresh()
                        })
                      }
                    >
                      取消排队
                    </button>
                  )}
                </div>
                <p>
                  {time(job.created)} · {job.deliveries.filter((x) => x.state === 'accepted').length} /{' '}
                  {job.deliveries.length} 个平台已接收
                </p>
                {job.deliveries.map((x) => (
                  <div key={x.platform} className="result">
                    <Brand id={x.platform} />
                    <strong>{site(x.platform).name}</strong>
                    <span className={active(x) ? 'pending' : x.state === 'accepted' ? 'ok' : 'warn'}>
                      {status[x.state]}
                    </span>
                    <small>{x.message}</small>
                    {['failed', 'expired'].includes(x.state) &&
                      (account(x.platform)?.state === 'connected' ? (
                        <button
                          className="link"
                          onClick={() =>
                            run(async () => {
                              await api('jobs/' + job.id + '/retry/' + x.platform, 'POST')
                              await refresh()
                            })
                          }
                        >
                          <RotateCw size={14} />
                          重试
                        </button>
                      ) : (
                        <button className="link" onClick={() => login(x.platform)}>
                          去登录
                        </button>
                      ))}
                  </div>
                ))}
              </section>
            ))}
            {jobs.length === limit && limit < 100 && (
              <button className="secondary" onClick={() => setLimit(limit + 20)}>
                加载更多
              </button>
            )}
          </div>
        )}
      </main>
      {message && (
        <div className="toast" role="status">
          <Info size={18} />
          {message}
          <button onClick={() => setMessage('')}>
            <X size={16} />
          </button>
        </div>
      )}
      {writing && (
        <Writer
          initial={d}
          accounts={accounts}
          media={media}
          generate={(draft, p) => api('ai/generate' + (p ? '?platform=' + p : ''), 'POST', draft)}
          close={() => setWriting(false)}
          apply={(draft) => {
            update(draft)
            setWriting(false)
            toast('已应用到工作台。点击保存草稿可保留到下次打开。')
          }}
        />
      )}
      {docs && (
        <div className="backdrop" onClick={() => setDocs(false)}>
          <section
            className="card modal"
            role="dialog"
            aria-modal="true"
            aria-label="AI 与 API 接入"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="section-title">
              <h2>AI 与 API 接入</h2>
              <button onClick={() => setDocs(false)}>
                <X size={20} />
              </button>
            </div>
            <h3>使用 AI Skill</h3>
            <p>安装项目中的 easy-geo 技能后，直接告诉 AI 要用哪个文件、发往哪些平台。</p>
            <blockquote>
              用 $easy-geo 查看 B 站和小红书的投稿选项，按这份说明分别写稿，只做预览。
            </blockquote>
            <h3>本地 REST API</h3>
            <div className="endpoint">
              <code>{base}</code>
              <button
                title="复制地址"
                onClick={() =>
                  void navigator.clipboard.writeText(base).then(() => toast('已复制接口地址'))
                }
              >
                <Copy size={16} />
              </button>
            </div>
            <p>
              使用用户目录下 .easy-geo/api-token 中的 Bearer 令牌。用 GET /options 查询可填项，POST
              /ai/generate 调用本机模型，POST /check 预览各平台稿件，POST /jobs
              提交。请求字段和示例见项目 README。
            </p>
          </section>
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
