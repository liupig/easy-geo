import { approve } from './workspace/Flow.tsx'
import { EditorReviews } from './workspace/EditorReview.tsx'
import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Video,
  Globe2,
  Images,
  FileText,
  MessageSquareText,
  Plus,
  Send,
  Check,
  X,
  ArrowUpRight,
  RefreshCw,
  LoaderCircle,
  History,
  Unplug,
  SquarePen,
  Bookmark,
  Trash2,
  Terminal,
  Info,
  UsersRound,
  ShieldCheck,
  ListChecks,
  ChevronRight,
  FileVideo,
  Cloud,
  FileImage,
  Copy,
  Inbox,
  Hash,
  RotateCw,
  SlidersHorizontal,
} from 'lucide-react'
import {
  active,
  blank,
  catalog,
  issues,
  kinds,
  mediaIds,
  site,
  status,
  specFor,
  toutiaoTitleLength,
  modeFor,
  resolved,
  type Account,
  type Draft,
  type Job,
  type Kind,
  type Media,
  type Platform,
} from '../src/shared.ts'
import './app.css'
import { PlatformDirectory, PlatformRows } from './Platforms.tsx'
import { Writer, setCategory } from './Writer.tsx'
import { BufferConnection } from './BufferConnection.tsx'
import { ArticleConnection } from './ArticleConnection.tsx'
import { DirectPanel, DirectSignIn, emptyDirect } from './Direct.tsx'
import { networks, formats, youtubeFormat, type Network } from '../src/direct/catalog.ts'
import { selectedDraft } from './workspace/targets.ts'
import { BaiduDistribution } from './workspace/BaiduDistribution.tsx'

import { LibraryBig, CalendarDays, FolderPlus, FolderOpen } from 'lucide-react'
import { UploadArt } from './UploadArt.tsx'
import { api } from './workspace/api.ts'
import { Profiles, emptyAccounts } from './workspace/Accounts.tsx'
import { Library, SaveRevision } from './workspace/Library.tsx'
import { Audit } from './workspace/Audit.tsx'
import { Health } from './workspace/Health.tsx'
import { PublishPreview } from './workspace/PublishPreview.tsx'
import { Integration } from './Integration.tsx'
import { Guide } from './workspace/Guide.tsx'
import { useRecovery, Restore } from './workspace/Recovery.tsx'
import { Assets } from './workspace/Media.tsx'
import { BaiduAccount, BaiduDrive, useBaiduBackup } from './workspace/BaiduDrive.tsx'
import { MarkdownImport } from './workspace/MarkdownImport.tsx'
import { Delivery } from './workspace/Delivery.tsx'
import { Batch, Calendar } from './workspace/Calendar.tsx'
import { Photo, Panel, useData, useTask } from './workspace/ui.tsx'
import type { Revision } from '../src/workspace/contracts.ts'
import './workspace/workspace.css'
import type { Coverage } from '../src/workspace/coverage.ts'
import { leaveView } from './workspace/Flow.tsx'
import { Verification, UploadProgress, uploadLocal } from './workspace/Uploads.tsx'
import './studio.css'
import { Requirements } from './workspace/Requirements.tsx'
import { Support, TargetCheck } from './workspace/Support.tsx'

const sections = [
  ['内容发布', SquarePen],
  ['平台账号', UsersRound],
  ['发布记录', History],
  ['历史草稿', LibraryBig],
  ['定时任务', CalendarDays],
] as const
const supportPage = sections.length
const requirementsPage = supportPage + 1
const tabs = { photo: Images, video: Video, article: FileText, post: MessageSquareText }
const loginStatus = { offline: '未登录', connected: '已登录', expired: '登录过期', opening: '等待登录' }
const connectionStatus = { connected: '已连接', offline: '未连接', expired: '已过期', opening: '连接中' }
const time = (ms: number) => new Date(ms).toLocaleString('zh-CN', { hour12: false })
const base = window.location.origin + '/api'
const previewInstance = window.location.hostname === '127.0.0.1' && window.location.port === '17322'
const sizes = (n: number) =>
  n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1024).toFixed(1) + ' KB'
function Brand({ id }: { id: Platform }) {
  return (
    <span className={'brand ' + id}>
      <img src={'/icons/' + site(id).icon} alt="" />
    </span>
  )
}
function resultSummary(job: Job) {
  const drafts = job.deliveries.filter((x) => modeFor(x.platform, job.draft.kind) === 'draft')
  const published = job.deliveries.length - drafts.length
  return [
    published &&
      job.deliveries.filter((x) => x.state === 'accepted').length + ' / ' + published + ' 个平台已接收',
    drafts.length &&
      drafts.filter((x) => x.state === 'drafted').length + ' / ' + drafts.length + ' 个平台已存草稿',
  ]
    .filter(Boolean)
    .join(' · ')
}
function jobName(d: Draft) {
  const first = resolved(d, d.platforms[0])
  return first.title || first.body.slice(0, 55)
}
function parameterPlatform() {
  return catalog.find((p) => location.hash === '#requirements/' + p.id)?.id ?? 'douyin'
}
function linkedPage() {
  if (location.hash.startsWith('#requirements')) return requirementsPage
  if (location.hash === '#support') return supportPage
  if (location.hash === '#accounts' || location.hash === '#accounts/baidu') return 1
  return 0
}
function App() {
  const [requirements, showRequirements] = useState<Platform>(parameterPlatform)
  const [direct, openDirect] = useState<Network | undefined>(() =>
    networks.find((id) => window.location.hash === '#direct/' + id),
  )
  const directState = useData('direct', emptyDirect, 4000)
  const [panel, pop] = useState(''),
    [receipt, inspect] = useState(''),
    [epoch, bump] = useState(0)
  const [historyFilter, filterHistory] = useState('')
  const matchesHistory = (job: Job, filter: string) =>
    !filter ||
    job.deliveries.some((x) => (filter === 'public' ? x.visibility === 'public' : x.state === filter))
  const [versions, setVersions] = useState<Partial<Record<Kind, Revision>>>({})
  const profiles = useData('accounts', emptyAccounts, 15000)
  const [connecting, setConnecting] = useState<Platform>()
  const [writing, setWriting] = useState<Platform>()
  const [scheduled, setScheduled] = useState(false)
  const [immediateAccounts, setImmediateAccounts] = useState(false)
  const [dragged, movePhoto] = useState<number>()
  const [tagsOpen, editTags] = useState(false)
  const [page, showPage] = useState(linkedPage)
  const currentSection = page === 3 || page === 4 ? 2 : page
  const [online, setOnline] = useState(false)
  const coverage = useData<{ items: Coverage; warning: string } | null>('coverage', null, 15000)
  const [calendarList, openList] = useState(false)
  function pageHash(index: number) {
    if (index === requirementsPage) return '#requirements/' + requirements
    if (index === supportPage) return '#support'
    if (index === 1) return '#accounts'
    return ''
  }
  function setPage(index: number, afterBatch = false) {
    openList(index === 4 && afterBatch)
    const hash = pageHash(index)
    if (hash || linkedPage()) {
      history.replaceState(null, '', location.pathname + location.search + hash)
    }
    window.scrollTo(0, 0)
    showPage(index)
    if (index === supportPage) {
      void coverage.reload()
    }
  }
  useEffect(() => {
    const move = () => {
      const target = networks.find((id) => location.hash === '#direct/' + id)
      openDirect(target)
      if (target) return
      if (location.hash === '#accounts/baidu') {
        history.replaceState(null, '', location.pathname + location.search + '#accounts')
        pop('baidu-oauth')
      }
      const next = linkedPage()
      if (next === requirementsPage) showRequirements(parameterPlatform())
      if (next) window.scrollTo(0, 0)
      showPage((old) => next || (pageHash(old) ? 0 : old))
    }
    if (location.hash === '#accounts/baidu') move()
    window.addEventListener('hashchange', move)
    return () => window.removeEventListener('hashchange', move)
  }, [])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [available, setAvailable] = useState<typeof catalog>([])
  const [jobs, setJobs] = useState<Job[]>([])
  const visibleJobs = jobs.filter((j) => matchesHistory(j, historyFilter))
  const verification = jobs.flatMap((job) => job.deliveries).find((x) => x.state === 'verifying')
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
  const [progress, setProgress] = useState<{ name: string; percent: number }>()
  const backup = useBaiduBackup(kind)
  const [distribution, setDistribution] = useState<Media[]>([])
  const managingDrive =
    panel === 'baidu-drive' ||
    panel === 'baidu-share' ||
    panel === 'baidu-backup' ||
    panel === 'baidu-open' ||
    panel === 'baidu-oauth'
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
  const current = versions[kind]
  const savedDrafts = useRef({ ...drafts })
  const [incoming, requestLoad] = useState<Revision>()
  const preserve = useTask()
  function unsaved(k: Kind) {
    return (
      drafts[k] !== savedDrafts.current[k] &&
      JSON.stringify(drafts[k]) !== JSON.stringify(savedDrafts.current[k])
    )
  }
  useEffect(() => {
    function protect(event: BeforeUnloadEvent) {
      if ((Object.keys(drafts) as Kind[]).some(unsaved)) {
        event.preventDefault()
        event.returnValue = true
      }
    }
    window.addEventListener('beforeunload', protect)
    return () => window.removeEventListener('beforeunload', protect)
  }, [drafts])
  const recovery = useRecovery(drafts, versions, unsaved, loading)
  function loadRevision(r: Revision) {
    if (loading || busy) {
      toast('请等当前操作完成后再载入稿件')
      return
    }
    if (unsaved(r.content.kind)) {
      requestLoad(r)
      return
    }
    applyRevision(r)
  }
  function applyRevision(r: Revision) {
    const k = r.content.kind
    recovery.clear(k)
    savedDrafts.current[k] = r.content
    requestLoad(undefined)
    setDrafts((ds) => ({ ...ds, [k]: r.content }))
    setVersions((v) => ({ ...v, [k]: r.id ? r : undefined }))
    setMedia((ms) => [...ms, ...r.media.filter((m) => !ms.some((o) => o.id === m.id))])
    setTags((t) => ({ ...t, [k]: r.content.tags.join('，') }))
    changeKind(k)
    setPage(0)
    pop('')
    toast('已载入工作台')
  }
  const filtered = available.filter((p) => p.kinds.includes(kind))
  const channels = directState.data.connections.filter(
    (c) => c.network === 'youtube' && c.mode === 'browser',
  )
  const linkedStudio =
    channels.find((c) => c.generation === d.youtubeWeb) ??
    channels.find((c) => !c.needsLogin) ??
    channels[0]
  const studio = linkedStudio?.needsLogin ? undefined : linkedStudio
  const webReady = !!studio && kind !== 'article'
  const webSelected = !!d.youtubeWeb && selected.includes('youtube')
  useEffect(() => {
    if (webSelected) setScheduled(false)
  }, [webSelected])
  const maxPhotos = webSelected ? 10 : 9
  const staleChannel = webSelected && (!studio || studio.generation !== d.youtubeWeb)
  const checkAccounts = accounts.map((a) =>
    a.id === 'youtube' ? { ...a, youtubeWeb: studio?.generation } : a,
  )
  const specs = selected.map((id) => specFor(id, kind, webSelected))
  const bufferTargets = specs.filter((s) => s.provider === 'buffer' && !s.studio)
  const draftTargets = specs.filter((s) => s.mode === 'draft')
  const needsCover = specs.filter((s) => s.cover === 'required')
  const cover = media.find((m) => m.id === d.cover)
  const clip = video ? media.find((m) => m.id === d.media[0]) : undefined
  const draftOnly = selected.length > 0 && draftTargets.length === selected.length
  const multiple = selected.filter((id) =>
    profiles.data.profiles.some((p) => p.platform === id && !p.primary && p.state === 'connected'),
  )
  const chooseTargets = multiple.length > 0 && !webSelected
  function openBatch(now = false) {
    setImmediateAccounts(now)
    pop('batch')
  }
  const account = (id: Platform) => accounts.find((a) => a.id === id)
  const ready = filtered
    .filter((p) =>
      p.id === 'youtube'
        ? webReady || (video && account(p.id)?.state === 'connected')
        : account(p.id)?.state === 'connected',
    )
    .map((p) => p.id)
  const connectedCount = new Set([
    ...accounts.filter((a) => a.state === 'connected').map((a) => a.id),
    ...directState.data.connections.filter((c) => !c.needsLogin).map((c) => c.network),
    ...profiles.data.profiles.filter((p) => p.state === 'connected').map((p) => p.platform),
  ]).size
  const orderedPlatforms = [...filtered].sort(
    (a, b) => Number(ready.includes(b.id)) - Number(ready.includes(a.id)),
  )
  const tagText = tags[kind] ?? d.tags.join('，')
  const independent = selected.filter((id) => d.variants?.[id])
  const sharedTitle = selected.filter((id) => d.variants?.[id]?.title === undefined)
  const sharedTags = selected.filter((id) => d.variants?.[id]?.tags === undefined)
  const sharedLimit = (ids: Platform[], key: 'title' | 'tags', fallback: number) => {
    const limits = ids.flatMap((id) =>
      specFor(id, kind)
        .fields.filter((f) => f.key === key)
        .map((f) => f.max ?? fallback),
    )
    return limits.length ? Math.min(...limits) : fallback
  }
  const maxTags = sharedLimit(sharedTags, 'tags', 5)
  const toutiaoOnly = sharedTitle.length === 1 && sharedTitle[0] === 'toutiao'
  const maxTitle = sharedLimit(
    toutiaoOnly ? sharedTitle : sharedTitle.filter((id) => id !== 'toutiao'),
    'title',
    100,
  )
  const titleLength = toutiaoOnly ? toutiaoTitleLength(d.title) : Array.from(d.title).length
  const update = (part: Partial<Draft>) =>
    setDrafts((ds) => {
      const current = ds[kind]
      const next = part.platforms ? selectedDraft(current, part.platforms) : current
      if (
        part.platforms?.includes('youtube') &&
        !current.platforms.includes('youtube') &&
        studio &&
        (!video || account('youtube')?.state !== 'connected')
      ) {
        next.youtubeWeb = studio.generation
        if (video) next.youtubeType ??= '普通视频'
      }
      return { ...ds, [kind]: { ...next, ...part } }
    })
  function reorder(from: number, to: number) {
    if (from < 0 || from >= d.media.length || from === to || to < 0 || to >= d.media.length) return
    const ids = [...d.media]
    ids.splice(to, 0, ...ids.splice(from, 1))
    update({ media: ids })
  }
  const toast = (s: string) => {
    setMessage(s)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setMessage(''), 4200)
  }
  async function refresh() {
    const [data, list] = await Promise.all([
      api<{ accounts: Account[]; platforms: { id: Platform }[] }>('platforms'),
      api<Job[]>('jobs?limit=' + limit),
    ])
    const registered = new Set(data.platforms.map((p) => p.id))
    setAvailable(catalog.filter((p) => registered.has(p.id)))
    setAccounts(data.accounts.filter((a) => registered.has(a.id)))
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
        const restored = Object.fromEntries(data.drafts.map((x) => [x.kind, x]))
        Object.assign(savedDrafts.current, restored)
        setDrafts((ds) => ({ ...ds, ...restored }))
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
      if (site(id).provider !== 'browser') return setConnecting(id)
      const data = await api<{ accounts: Account[] }>('platforms/' + id + '/login', 'POST')
      setAccounts(data.accounts)
      toast('请在新窗口登录' + site(id).name + '，验证通过后窗口会自动关闭')
    })
  const verify = (id: Platform) =>
    run(async () => {
      toast(
        site(id).provider === 'buffer'
          ? '正在核对 Buffer 渠道…'
          : site(id).provider === 'articleApi'
            ? '正在核对文章 API 身份…'
            : '正在打开创作页检测登录状态…',
      )
      const a = await api<Account>('platforms/' + id + '/verify', 'POST')
      await refresh()
      toast(a.state === 'connected' ? site(id).name + ' 连接正常' : a.message)
    })
  const logout = (id: Platform) =>
    run(async () => {
      if (!(await approve('断开' + site(id).name + '？将移除本机保存的登录状态。'))) return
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
      savedDrafts.current[kind] = d
      recovery.clear(kind)
      toast('已保存' + kinds[kind] + '草稿到本机')
    })
  const clear = () =>
    run(async () => {
      if (!(await approve('确定清空当前' + kinds[kind] + '及本地草稿？'))) return
      const empty = blank(kind)
      await api('drafts', 'PUT', empty)
      recovery.clear(kind)
      savedDrafts.current[kind] = empty
      setDrafts((ds) => ({ ...ds, [kind]: empty }))
      setVersions((v) => ({ ...v, [kind]: undefined }))
      setTags({ ...tags, [kind]: '' })
      toast('已清空')
    })
  const upload = (files: FileList, asCover = false) =>
    run(async () => {
      const list = Array.from(files)
      if (!list.length) return
      if ((video && list.length > 1) || (photo && list.length + d.media.length > maxPhotos))
        throw Error(video ? '每次选择一个视频' : '最多上传 ' + maxPhotos + ' 张图片')
      if (list.some((f) => !(video && !asCover ? /\.(mp4|mov)$/i : /\.(jpg|jpeg|png)$/i).test(f.name)))
        throw Error('素材格式不匹配')
      if (photo && webSelected && list.some((f) => f.size > 16 * 1024 ** 2))
        throw Error('YouTube 社区图片每张不能超过 16 MB')
      if (list.some((f) => !f.size)) throw Error('所选文件为空，请重新选择')
      if (video && !asCover && bufferTargets.length && list[0].size > 1024 ** 3)
        throw Error('Buffer 视频上限 1 GB')
      if (list.some((f) => f.size > (video && !asCover ? 2048 : 20) * 1024 ** 2))
        throw Error('素材超过大小限制')
      const ids = video ? [] : [...d.media]
      for (const file of list) {
        const body = new FormData()
        body.append('file', file)
        const m = await uploadLocal<Media>('media', body, file.name, setProgress)
        if (!asCover) backup.enqueue(m)
        ids.push(m.id)
        setMedia((prev) => [...prev, m])
        update(asCover ? { cover: m.id } : { media: [...ids] })
      }
    })
  const publish = () =>
    run(async () => {
      if (scheduled) return
      const errors = issues(d, checkAccounts, media)
      if (errors.length) throw Error(errors[0])
      const json = Array.from(
        new Uint8Array(
          await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(d))),
        ),
      ).join('-')
      const prior = JSON.parse(sessionStorage.getItem('submission') || 'null')
      const key = prior?.json === json ? prior.key : crypto.randomUUID()
      sessionStorage.setItem('submission', JSON.stringify({ json, key }))
      const headers: Record<string, string> = {}
      if (current?.id) headers['X-Revision-Id'] = current.id
      let job: Job
      try {
        job = await api<Job>('jobs', 'POST', d, key, headers)
      } catch (e) {
        if (!(e as Error).message.startsWith('发现相同投稿')) throw e
        if (!(await approve('同一账号已存在相同投稿。请先核实原作品，仍然确认需要重发吗？'))) return
        job = await api<Job>('jobs', 'POST', d, key, { ...headers, 'X-Confirm-Repeat': 'yes' })
      }
      sessionStorage.removeItem('submission')
      setJobs((prev) => [job, ...prev.filter((j) => j.id !== job.id)])
      filterHistory('')
      setPage(2)
      toast(draftOnly ? '已加入队列，等待平台确认保存草稿' : '已加入发布队列')
      await refresh()
    })
  function toggle(id: Platform) {
    update({ platforms: selected.includes(id) ? selected.filter((p) => p !== id) : [...selected, id] })
  }
  const selectAll = () => update({ platforms: ready.every((p) => selected.includes(p)) ? [] : ready })
  function accountRow(id: Platform, manage = false) {
    const viaBuffer = site(id).provider === 'buffer'
    const webAccount =
      viaBuffer && directState.data.connections.find((c) => c.network === id && !c.needsLogin)
    const reconnectStudio = id === 'youtube' && linkedStudio?.needsLogin && !webAccount
    const browserChannel =
      id === 'youtube' &&
      webReady &&
      !manage &&
      (!video || webSelected || account(id)?.state !== 'connected')
    const states = manage || viaBuffer ? connectionStatus : loginStatus
    const a = account(id),
      state = a?.state ?? 'offline',
      on = state === 'connected',
      opening = state === 'opening',
      checked = selected.includes(id)
    const labels = profiles.data.profiles
      .filter((a) => a.platform === id && a.state === 'connected')
      .map((a) => a.label)
    const info = (
      <>
        <Brand id={id} />
        <span className="name">
          {site(id).name}
          {browserChannel && <small className="channel-name">{studio?.identity.label}</small>}
          {id === 'x' && webAccount && (
            <small className="channel-name">{webAccount.identity.label} · 直连</small>
          )}
          {(viaBuffer || site(id).provider === 'articleApi') && on && !browserChannel && (
            <small className="channel-name">{a?.message}</small>
          )}
          {!manage && modeFor(id, kind) === 'draft' && <span className="draft-note">仅存草稿</span>}
          {!manage && (
            <TargetCheck
              entry={coverage.data?.items[id + '/' + kind]}
              buffer={viaBuffer && !browserChannel}
            />
          )}
          {manage && !!labels.length && <small className="profile-labels">{labels.join(' · ')}</small>}
        </span>
        {manage && (
          <small className="format-list">
            {site(id).kinds.map((k, i) => (
              <span key={k} className="cv-kind">
                {i > 0 ? ' · ' : ''}
                {kinds[k]}
                {modeFor(id, k) === 'draft' ? ' · 仅存草稿' : ''}
                <TargetCheck
                  entry={coverage.data?.items[id + '/' + k]}
                  buffer={viaBuffer && !(id === 'youtube' && k !== 'video')}
                />
              </span>
            ))}
          </small>
        )}
      </>
    )
    const extra = profiles.data.profiles.some(
      (p) => p.platform === id && !p.primary && p.state === 'connected',
    )
    if ((browserChannel || ((on || extra) && (id !== 'youtube' || video))) && !manage)
      return (
        <button
          type="button"
          key={id}
          className={'platform pick ' + (checked ? 'chosen' : '')}
          aria-pressed={checked}
          disabled={busy || loading}
          onClick={() => toggle(id)}
        >
          {info}
          <span className="push ok">
            {browserChannel ? (
              staleChannel ? (
                '重新勾选'
              ) : (
                '网页直连'
              )
            ) : checked && d.variants?.[id] ? (
              <span className="writer-pill">独立文案</span>
            ) : !on && extra ? (
              '多账号'
            ) : (
              states[state]
            )}
          </span>
          <span className="check">{checked && <Check size={14} />}</span>
        </button>
      )
    return (
      <div key={id} className={'platform ' + (manage ? 'manage' : checked ? 'chosen' : '')}>
        {info}
        <div className={'push state' + (on || extra || webAccount ? ' ok' : '')}>
          <span className={'dot ' + (webAccount || extra ? 'connected' : state)} />
          {webAccount
            ? '已登录'
            : reconnectStudio && !on
              ? '需重新登录'
              : on && viaBuffer
                ? 'Buffer 已连接'
                : extra && !on
                  ? '其他账号在线'
                  : states[state]}
        </div>
        <div className="account-actions">
          {viaBuffer &&
            (reconnectStudio ? (
              <DirectSignIn
                p="youtube"
                format={youtubeFormat(d)}
                data={directState.data}
                reload={directState.reload}
                disabled={busy || !online}
                onStart={() => openDirect('youtube')}
              />
            ) : webAccount || directState.error ? (
              <button className="link" onClick={() => openDirect(id as Network)}>
                直连投稿
              </button>
            ) : (
              <DirectSignIn
                p={id as Network}
                format={id === 'youtube' ? youtubeFormat(d) : formats[id as Network][0]}
                data={directState.data}
                reload={directState.reload}
                disabled={busy || !online}
                onStart={() => openDirect(id as Network)}
              />
            ))}
          {opening ? (
            <LoaderCircle size={17} className="spin" />
          ) : on ? (
            <>
              <button disabled={busy} className="link" onClick={() => verify(id)}>
                检测连接
              </button>
              <button disabled={busy} className="link muted" onClick={() => logout(id)}>
                <Unplug size={15} />
                断开
              </button>
            </>
          ) : !viaBuffer || (manage && id !== 'x') ? (
            <button disabled={busy || !online} className="link login" onClick={() => login(id)}>
              {viaBuffer
                ? manage
                  ? '连接 Buffer'
                  : '连接'
                : site(id).provider === 'articleApi'
                  ? '连接 API'
                  : '登录'}
              {manage && <ArrowUpRight size={14} />}
            </button>
          ) : null}
          {!manage && viaBuffer && !checked && (id !== 'youtube' || video) && (
            <button className="link" disabled={busy || loading} onClick={() => toggle(id)}>
              选择平台
            </button>
          )}
          {!manage && checked && (
            <button className="link" onClick={() => toggle(id)}>
              移除选择
            </button>
          )}
        </div>
        {a?.message && !opening && !on && <small className="reason">{a.message}</small>}
      </div>
    )
  }

  return (
    <>
      <header
        className="app-bar"
        onClickCapture={(e) => {
          const target = (e.target as Element).closest('button')
          if (target && document.querySelector('#workflow > .flow-page,.decision')) {
            e.stopPropagation()
            leaveView(() => target.click())
          }
        }}
      >
        <button className="logo" onClick={() => setPage(0)}>
          <img src="/logo.svg" alt="" />
          <span>Easy GEO</span>
        </button>
        <nav aria-label="主导航">
          {sections.slice(0, 3).map(([text, Icon], i) => (
            <button
              key={text}
              aria-current={!direct && currentSection === i ? 'page' : undefined}
              onClick={() => setPage(i)}
            >
              <Icon size={18} />
              <span>{text}</span>
            </button>
          ))}
          <button className="direct-nav" aria-pressed={!!direct} onClick={() => openDirect('youtube')}>
            <Globe2 size={18} />
            <span>海外直连</span>
          </button>
        </nav>
        <div className="service">
          <i className={'dot ' + (online ? 'connected' : 'expired')} />
          <div>
            {online ? '本地服务在线' : '服务未连接'}
            <small>
              {available.length} 个平台 · 已连接 {connectedCount} 个
            </small>
          </div>
        </div>
        <div className="app-tools">
          <button
            aria-pressed={!direct && (page === supportPage || page === requirementsPage)}
            title="支持与验收"
            aria-label="支持与验收"
            onClick={() => setPage(supportPage)}
          >
            <ListChecks size={18} />
            <span>支持与验收</span>
          </button>
          <button title="外部工具接入" aria-label="外部工具接入" onClick={() => setDocs(true)}>
            <Terminal size={18} />
            <span>外部工具接入</span>
          </button>
        </div>
      </header>
      <main className={'workbench page-' + page}>
        {!direct && <EditorReviews items={directState.data.editors} refresh={directState.reload} />}
        {previewInstance && (
          <div className="ws-preview-notice">
            <b>独立环境</b>数据单独保存，发布将实际提交。
          </div>
        )}
        {online && verification && (
          <div className="registry-warning verification" role="alert">
            <ShieldCheck size={20} />
            <div>
              <strong>{site(verification.platform).name}等待本人扫码</strong>
              <div>{verification.message}</div>
              {verification.platform === 'douyin' && <Verification />}
            </div>
          </div>
        )}
        {online && available.length < catalog.length && (
          <p role="status" className="registry-warning">
            当前服务仅提供 {available.length} / {catalog.length} 个平台
          </p>
        )}
        <div className="heading" id="send-actions">
          <div className="page-title">
            <h1>
              {page === requirementsPage
                ? '投稿参数'
                : page === supportPage
                  ? '支持与验收'
                  : sections[page][0]}
            </h1>
            {page === 0 && (
              <small role="status">
                {recovery.messages[kind] ||
                  (loading ? '读取草稿中…' : current ? '已载入历史草稿' : '本机草稿')}
              </small>
            )}
          </div>
          {page === 0 ? (
            <>
              <div className="types" role="group" aria-label="内容类型">
                {(Object.keys(tabs) as Kind[]).map((k) => {
                  const Icon = tabs[k]
                  return (
                    <button
                      key={k}
                      aria-pressed={k === kind}
                      onClick={() => changeKind(k)}
                      disabled={busy}
                    >
                      <Icon size={16} />
                      {kinds[k]}
                    </button>
                  )
                })}
              </div>
              <div className="actions publish">
                <button className="secondary" disabled={busy || loading} onClick={save}>
                  <Bookmark size={16} />
                  保存草稿
                </button>
                <button
                  className="primary"
                  disabled={
                    !selected.length ||
                    busy ||
                    loading ||
                    !online ||
                    staleChannel ||
                    (webSelected && directState.data.backgroundOnly) ||
                    (selected.includes('youtube') && !video && !webSelected) ||
                    bufferTargets.some(
                      (t) => account(t.id)?.state !== 'connected' && !multiple.includes(t.id),
                    )
                  }
                  onClick={
                    scheduled ? () => openBatch() : chooseTargets ? () => openBatch(true) : publish
                  }
                >
                  {busy ? <LoaderCircle className="spin" size={16} /> : <Send size={16} />}
                  {scheduled
                    ? '设置定时发布'
                    : chooseTargets
                      ? '选择发布账号'
                      : webSelected && selected.length === 1
                        ? '后台填稿到 YouTube'
                        : draftOnly
                          ? '保存到平台草稿箱'
                          : draftTargets.length
                            ? '提交到 ' + selected.length + ' 个平台'
                            : '发布' + (selected.length ? '到 ' + selected.length + ' 个平台' : '')}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="actions">
                {(page === supportPage || page === requirementsPage) && (
                  <button
                    className="secondary"
                    onClick={() => setPage(page === supportPage ? requirementsPage : supportPage)}
                  >
                    <ListChecks size={16} />
                    {page === supportPage ? '投稿参数' : '查看验收'}
                  </button>
                )}
                {page === 1 && (
                  <>
                    <button className="primary" onClick={() => pop('profiles')}>
                      <UsersRound size={16} />
                      多账号与分组
                    </button>
                  </>
                )}
                {(page === 2 || page === 3 || page === 4) && (
                  <>
                    {page !== 2 && (
                      <button className="secondary" onClick={() => setPage(2)}>
                        返回发布记录
                      </button>
                    )}
                    {page !== 3 && (
                      <button className="secondary" onClick={() => setPage(3)}>
                        <LibraryBig size={15} />
                        历史草稿
                      </button>
                    )}
                    {page !== 4 && (
                      <button className="secondary" onClick={() => setPage(4)}>
                        <CalendarDays size={15} />
                        定时任务
                      </button>
                    )}
                  </>
                )}
                {page === 2 && (
                  <button className="secondary" onClick={() => openDirect('youtube')}>
                    海外直连记录
                  </button>
                )}
                {page === 3 && (
                  <button className="primary" onClick={() => pop('save')}>
                    <FolderPlus size={16} />
                    从工作台存入
                  </button>
                )}
                {page === 4 && (
                  <button
                    className="primary"
                    onClick={() => {
                      if (webSelected) toast('YouTube 网页稿件请在工作台内确认发布或设置时间')
                      else if (selected.length) pop('batch')
                      else {
                        setPage(0)
                        setScheduled(true)
                        toast('请先选择发布账号并编辑稿件')
                      }
                    }}
                  >
                    <CalendarDays size={16} />
                    新建定时任务
                  </button>
                )}
                <button
                  className="secondary refresh-action"
                  aria-label="刷新"
                  title="刷新"
                  onClick={() =>
                    run(async () => {
                      await refresh()
                      await coverage.reload()
                      bump((n) => n + 1)
                      toast('已更新')
                    })
                  }
                >
                  <RefreshCw size={15} />
                </button>
              </div>
            </>
          )}
        </div>
        {page === 0 && (
          <>
            <Restore
              kind={kind}
              rows={recovery.recoveries.data}
              reload={recovery.recoveries.reload}
              restore={async (s, base) => {
                if (unsaved(kind) && !(await approve('替换当前未保存的编辑内容？'))) return
                setDrafts((v) => ({ ...v, [kind]: s.content }))
                setVersions((v) => ({ ...v, [kind]: base }))
                setTags((v) => ({ ...v, [kind]: s.content.tags.join('，') }))
                setMedia((ms) => [...ms, ...s.media.filter((m) => !ms.some((o) => o.id === m.id))])
                toast('已恢复到编辑器，原记录保留至手动清理')
              }}
            />
          </>
        )}
        {page === 0 && (
          <div className="layout">
            <section className="card compose" id="compose-content">
              {progress && <UploadProgress {...progress} />}
              <fieldset disabled={busy || loading}>
                <button
                  type="button"
                  className="ws-jump"
                  onClick={() =>
                    document.getElementById('publish-targets')?.scrollIntoView({ block: 'start' })
                  }
                >
                  <span>选择平台与排期</span>
                  <span>
                    {selected.length
                      ? '已选 ' + selected.length + ' 个平台'
                      : '共 ' + filtered.length + ' 个平台'}{' '}
                    ↓
                  </span>
                </button>
                {(article || photo) && (
                  <MarkdownImport
                    key={kind}
                    draft={d}
                    apply={(patch, items) => {
                      setMedia((ms) => [...ms, ...items.filter((i) => !ms.some((m) => m.id === i.id))])
                      update(patch)
                      toast('已导入正文，转存 ' + items.length + ' 张本地图片')
                    }}
                  />
                )}
                {(video || photo) && (
                  <>
                    <div className="section-title media-label bd-entry">
                      <span>
                        {video ? '视频素材' : '图文素材 · ' + d.media.length + ' / ' + maxPhotos + ' 张'}
                      </span>
                      <div className="bd-links">
                        <button className="link" onClick={() => pop('baidu')}>
                          <Cloud size={16} />
                          百度网盘
                        </button>
                        <button className="link" onClick={() => pop('baidu-drive')}>
                          按目录分发
                        </button>
                        <button className="link" onClick={() => pop('assets')}>
                          <FolderOpen size={16} />
                          已上传文件
                        </button>
                      </div>
                    </div>
                    {backup.active && (
                      <label className="bd-active">
                        <input type="checkbox" checked onChange={() => backup.change(false)} />
                        本地{video ? '视频' : '图片'}自动备份到百度网盘
                      </label>
                    )}
                    {backup.message && <small role="status">{backup.message}</small>}
                    <div className={photo && d.media.length ? 'thumb-grid' : 'uploads'}>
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
                      {d.media.length < (video ? 1 : maxPhotos) && (
                        <button
                          aria-label={video ? '上传视频' : '上传图片'}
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
                          {d.media.length ? <Plus size={18} /> : <UploadArt />}
                          <strong>
                            <em>点击上传{video ? '视频' : '图片'}</em>，或拖放文件到这里
                          </strong>
                          <small>
                            {video
                              ? 'MP4、MOV · 最大 ' + (bufferTargets.length ? 1 : 2) + ' GB'
                              : webSelected
                                ? 'JPG、PNG · 最多 10 张 · 每张最大 16 MB'
                                : 'JPG、PNG · 最多 9 张 · 每张最大 20 MB'}
                          </small>
                        </button>
                      )}
                      {d.media.map((id, index) => {
                        const m = media.find((x) => x.id === id)
                        return (
                          <div
                            className={photo ? 'file thumb' : 'file'}
                            key={id}
                            title={m?.name}
                            draggable={photo}
                            onDragStart={(e) => {
                              movePhoto(index)
                              e.dataTransfer.effectAllowed = 'move'
                            }}
                            onDragEnd={() => movePhoto(undefined)}
                            onDragOver={(e) => {
                              if (dragged !== undefined) e.preventDefault()
                            }}
                            onDrop={(e) => {
                              if (dragged !== undefined) {
                                e.preventDefault()
                                reorder(dragged, index)
                                movePhoto(undefined)
                              }
                            }}
                          >
                            {photo && m ? (
                              <>
                                <Photo id={id} />
                                {index === 0 && <small className="cover-label">封面</small>}
                              </>
                            ) : (
                              <>
                                {video ? <FileVideo /> : <FileImage />}
                                <span>{m?.name ?? '素材不可用'}</span>
                                <small>{m && sizes(m.size)}</small>
                              </>
                            )}
                            <div className="file-buttons">
                              {photo && d.media.length > 1 && (
                                <>
                                  <button
                                    title="前移"
                                    disabled={!index}
                                    onClick={() => reorder(index, index - 1)}
                                  >
                                    ←
                                  </button>
                                  <button
                                    title="后移"
                                    disabled={index === d.media.length - 1}
                                    onClick={() => reorder(index, index + 1)}
                                  >
                                    →
                                  </button>
                                </>
                              )}
                              <button
                                title="移除"
                                onClick={() => update({ media: d.media.filter((_, i) => i !== index) })}
                              >
                                <X size={14} />
                              </button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </>
                )}
                {kind !== 'post' && (
                  <label className="editor-title">
                    {video ? '视频标题' : photo ? '图文标题' : '文章标题'}
                    {(!selected.length ||
                      sharedTitle.some((id) =>
                        specs
                          .find((s) => s.id === id)
                          ?.fields.some((f) => f.key === 'title' && f.required),
                      )) && <b>*</b>}
                    <div className="input">
                      <input
                        value={d.title}
                        placeholder="输入标题"
                        maxLength={100}
                        onChange={(e) => update({ title: e.target.value })}
                      />
                      <small className={titleLength > maxTitle ? 'warn' : ''}>
                        {titleLength} / {maxTitle}
                      </small>
                    </div>
                    {specs.map((s) => {
                      const title = s.fields.find((f) => f.key === 'title')
                      return title?.min && sharedTitle.includes(s.id) ? (
                        <p key={s.id} className="platform-hint">
                          {s.name}
                          {title.label} · {title.hint ?? `${title.min}–${title.max} 字`}
                          {s.id === 'toutiao' &&
                            !toutiaoOnly &&
                            `，当前 ${toutiaoTitleLength(d.title)} 字`}
                        </p>
                      ) : null
                    })}
                  </label>
                )}
                {needsCover.length > 0 && (
                  <div className="cover-slot">
                    <label htmlFor="cover">
                      {needsCover.map((s) => s.name).join('、')}横版封面<b>*</b>
                    </label>
                    <input
                      hidden
                      id="cover"
                      type="file"
                      accept=".png,.jpg,.jpeg"
                      onChange={(e) => {
                        if (e.target.files) void upload(e.target.files, true)
                        e.target.value = ''
                      }}
                    />
                    <button
                      className="secondary"
                      onClick={() => document.getElementById('cover')?.click()}
                    >
                      {cover ? '更换封面' : '上传封面'}
                    </button>
                    <small>{cover ? cover.name : '横版 JPG、PNG · 最大 20 MB'}</small>
                  </div>
                )}
                {(!selected.length || specs.some((s) => s.fields.some((f) => f.key === 'body'))) && (
                  <label>
                    {video ? '视频描述' : article ? '文章正文' : photo ? '图文正文' : '动态内容'}
                    {(!selected.length
                      ? !video
                      : specs.some((s) => s.fields.some((f) => f.key === 'body' && f.required))) &&
                      (!selected.length ||
                        selected.some((id) => d.variants?.[id]?.body === undefined)) && <b>*</b>}
                    <div className="input body">
                      <textarea
                        className={article || kind === 'post' ? 'long' : ''}
                        value={d.body}
                        maxLength={100000}
                        placeholder={
                          video ? '输入视频描述' : kind === 'post' ? '输入动态内容' : '输入正文'
                        }
                        onChange={(e) => update({ body: e.target.value })}
                      />
                      <small>{Array.from(d.body).length} 字</small>
                    </div>
                  </label>
                )}
                {(!selected.length || specs.some((s) => s.fields.some((f) => f.key === 'tags'))) && (
                  <div className="topics">
                    {d.tags.length > 0 && !tagsOpen ? (
                      <>
                        {d.tags.map((tag, i) => (
                          <span key={i}>
                            #{tag}
                            <button
                              aria-label={'移除标签 ' + tag}
                              onClick={() => {
                                const rest = d.tags.filter((_, j) => j !== i)
                                setTags({ ...tags, [kind]: rest.join('，') })
                                update({ tags: rest })
                              }}
                            >
                              <X size={13} />
                            </button>
                          </span>
                        ))}
                        <button className="link" onClick={() => editTags(true)}>
                          ＋ {article ? '编辑标签' : '添加话题'}
                        </button>
                      </>
                    ) : (
                      <label>
                        <div className="input">
                          <Hash size={15} />
                          <input
                            aria-label={article ? '文章标签' : '话题标签'}
                            autoFocus={tagsOpen}
                            onFocus={() => editTags(true)}
                            onBlur={() => editTags(false)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
                            }}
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
                          <small className={d.tags.length > maxTags ? 'warn' : ''}>
                            {d.tags.length} / {maxTags}
                          </small>
                        </div>
                      </label>
                    )}
                  </div>
                )}
                {specs
                  .filter((s) => !s.fields.some((f) => f.key === 'body'))
                  .map((s) => (
                    <p className="platform-hint" key={s.id}>
                      {s.name} · 仅提交标题
                    </p>
                  ))}
                {specs.flatMap(({ id, fields }) =>
                  fields.map((f) => {
                    const key = f.key
                    const label = f.formLabel ?? f.label
                    if (f.type === 'boolean' && f.owner === 'user')
                      return (
                        <label className="rights" key={id + key}>
                          <input
                            type="checkbox"
                            checked={!!resolved(d, id)[key]}
                            onChange={(e) => update({ [key]: e.target.checked })}
                          />
                          {label}
                          {key === 'biliDynamicRules' && (
                            <a
                              href="https://t.bilibili.com/h5/dynamic/specification"
                              target="_blank"
                              rel="noreferrer"
                            >
                              查看规范
                            </a>
                          )}
                        </label>
                      )
                    if (f.type !== 'choice') return null
                    return (
                      <label key={id + key}>
                        {label}
                        {f.required && <b>*</b>}
                        <select
                          value={String(resolved(d, id)[key] ?? '')}
                          onChange={(e) => {
                            const value = e.target.value
                            update(
                              key === 'biliCategory' || key === 'category'
                                ? setCategory(d, id, key, value)
                                : { [key]: value },
                            )
                          }}
                        >
                          {f.defaultValue === undefined && (
                            <option value="">{f.placeholder ?? '请选择' + f.label}</option>
                          )}
                          {f.choices?.map((x) => (
                            <option key={x}>{x}</option>
                          ))}
                        </select>
                      </label>
                    )
                  }),
                )}
                <div className="ws-tools">
                  {!!selected.length && (
                    <button onClick={() => setWriting(selected[0])}>
                      <SlidersHorizontal size={15} />
                      分平台设置
                    </button>
                  )}
                  {independent.length > 0 && <small>{independent.length} 个平台使用独立文案</small>}
                  <button onClick={() => pop('save')}>
                    <FolderPlus size={15} />
                    {current ? '保存新版本' : '另存草稿'}
                  </button>
                  {article && (
                    <button onClick={() => pop('baidu')}>
                      <Cloud size={16} />
                      百度网盘
                    </button>
                  )}
                  {article && (
                    <button onClick={() => pop('assets')}>
                      <FolderOpen size={16} />
                      已上传文件
                    </button>
                  )}
                  <button className="clear-draft" onClick={clear}>
                    <Trash2 size={14} />
                    清空
                  </button>
                  {current && (
                    <small>
                      稿件 {current.doc.slice(0, 8)} · 版本 {current.id.slice(0, 8)}
                    </small>
                  )}
                </div>
              </fieldset>
            </section>
            <aside className="account-column" aria-label="目标账号与发布时间">
              <section className="card targets" id="publish-targets">
                <div className="section-title">
                  <h2>发布账号</h2>
                  <button
                    className="ws-back-editor"
                    onClick={() => document.getElementById('send-actions')?.scrollIntoView()}
                  >
                    返回编辑 ↑
                  </button>
                  <button
                    className="link"
                    title="刷新账号"
                    aria-label="刷新账号"
                    onClick={() => run(refresh)}
                  >
                    <RefreshCw size={16} />
                  </button>
                </div>
                <div className="select">
                  <span>
                    已选 {selected.length} / {filtered.length} 个平台
                  </span>
                  <button
                    className="link"
                    disabled={busy || loading || !ready.length}
                    onClick={selectAll}
                  >
                    {ready.length && ready.every((p) => selected.includes(p))
                      ? '取消全选'
                      : '全选已登录'}
                  </button>
                </div>
                <PlatformRows platforms={orderedPlatforms} render={accountRow} />
                {!!multiple.length && (
                  <div className="multi-note">
                    <b>{multiple.map((id) => site(id).name).join('、')} · 多账号</b>
                    {webSelected
                      ? '当前使用默认账号。其他账号请与 YouTube 网页频道分开提交。'
                      : '下一步可逐个选择账号，或按分组提交。'}
                    {!webSelected && (
                      <button className="link" onClick={() => openBatch(!scheduled)}>
                        选择账号与分组 <ChevronRight size={14} />
                      </button>
                    )}
                  </div>
                )}
                <div className="account-footer">
                  <button className="link" onClick={() => setPage(1)}>
                    管理全部账号
                    <ChevronRight size={13} />
                  </button>
                  <a
                    className="link"
                    href={'#requirements/' + (selected[0] ?? filtered[0]?.id ?? 'douyin')}
                  >
                    投稿参数
                  </a>
                  <button className="link" onClick={() => setPage(supportPage)}>
                    查看验收
                  </button>
                </div>
                {!!draftTargets.length && (
                  <p className="delivery-note">
                    {draftTargets.map((s) => s.name).join('、')}仅存草稿
                    {!draftOnly &&
                      '，其余 ' + (selected.length - draftTargets.length) + ' 个平台直接投稿'}
                  </p>
                )}
                {webSelected && (
                  <p className="delivery-note">
                    {directState.data.backgroundOnly
                      ? '已开启仅自动提交，YouTube 网页频道需要页内确认，请在平台账号页调整设置。'
                      : staleChannel
                        ? '网页频道已更换或断开，请移除 YouTube 后重新选择。'
                        : '系统会在后台上传并填稿。请在工作台的「待你确认」里核对内容、可见范围和声明，再确认发布。'}
                  </p>
                )}
                {studio &&
                  selected.includes('youtube') &&
                  (channels.length > 1 || (video && account('youtube')?.state === 'connected')) && (
                    <label>
                      YouTube 投稿方式
                      <select
                        value={webSelected ? d.youtubeWeb : 'buffer'}
                        onChange={(e) =>
                          update({
                            youtubeWeb: e.target.value === 'buffer' ? undefined : e.target.value,
                          })
                        }
                      >
                        {staleChannel && (
                          <option value={d.youtubeWeb} disabled>
                            原频道已失效
                          </option>
                        )}
                        {channels
                          .filter((c) => !c.needsLogin)
                          .map((c) => (
                            <option key={c.generation} value={c.generation}>
                              网页直连 · {c.identity.label}
                            </option>
                          ))}
                        {video && account('youtube')?.state === 'connected' && (
                          <option value="buffer">Buffer · {account('youtube')?.message}</option>
                        )}
                      </select>
                    </label>
                  )}
                {bufferTargets.length > 0 && (
                  <p className="delivery-note">
                    {bufferTargets.map((p) => p.name).join('、')} 将通过 Buffer 发送文案和素材
                  </p>
                )}
              </section>
              <section className="card timing">
                <h2>发布时间</h2>
                {webSelected && <small>YouTube 网页投稿需要页内确认，仅支持立即填稿。</small>}
                <div className="time-options">
                  <label>
                    <input
                      name="when"
                      type="radio"
                      checked={!scheduled}
                      onChange={() => setScheduled(false)}
                    />
                    立即发布
                  </label>
                  <label>
                    <input
                      name="when"
                      type="radio"
                      checked={scheduled}
                      disabled={webSelected}
                      onChange={() => setScheduled(true)}
                    />
                    定时发布
                  </label>
                </div>
                <button
                  className="link"
                  disabled={busy || loading || !selected.length || webSelected}
                  onClick={() => pop('batch')}
                >
                  <CalendarDays size={15} />
                  多账号与排期
                  <ChevronRight size={14} />
                </button>
              </section>
            </aside>
            <aside className="review-column" aria-label="预览与核对">
              <PublishPreview
                key={kind}
                draft={d}
                videoInfo={
                  clip
                    ? [clip.name.split('.').pop()?.toUpperCase(), sizes(clip.size)].join(' · ')
                    : undefined
                }
                disabled={busy || loading}
                edit={setWriting}
              />
              <Guide
                d={d}
                accounts={checkAccounts}
                media={media}
                plan={() =>
                  webSelected ? document.getElementById('send-actions')?.scrollIntoView() : pop('batch')
                }
              />
            </aside>
          </div>
        )}
        {page === 3 && (
          <Library assets={() => pop('assets')} key={epoch} open={loadRevision} receipt={inspect} />
        )}
        {page === 4 && <Calendar key={epoch} receipt={inspect} initialList={calendarList} />}
        {page === requirementsPage && <Requirements initial={requirements} direct={directState.data} />}
        {page === supportPage && (
          <>
            {coverage.error}
            {coverage.data?.warning && (
              <div className="registry-warning" role="status">
                {coverage.data.warning}
              </div>
            )}
            {(!coverage.error || coverage.data) && (
              <Support
                platforms={available}
                accounts={accounts}
                extra={profiles.data.profiles
                  .filter((p) => !p.primary && p.state === 'connected')
                  .map((p) => p.platform)}
                direct={directState.data}
                data={coverage.data?.items ?? null}
                receipt={inspect}
              />
            )}
          </>
        )}
        {page === 1 && (
          <BaiduAccount
            revision={epoch}
            onDisconnect={() => {
              if (backup.target === 'drive') backup.disconnect()
            }}
            browse={(tab) => pop('baidu-' + tab)}
          />
        )}
        {page === 1 && (
          <section className="card background-preference">
            <div>
              <h2>后台上传 · 仅自动提交</h2>
              <small>
                {directState.data.backgroundLocked ? '部署配置已锁定。' : ''}
                只有登录会打开浏览器。上传、核对和发布都在后台运行。开启此开关后，需在工作台手动确认的投稿会在上传前停止。
              </small>
            </div>
            <button
              className="secondary"
              role="switch"
              aria-label="仅自动提交"
              aria-checked={!!directState.data.backgroundOnly}
              disabled={busy || !directState.data.instance || directState.data.backgroundLocked}
              onClick={() =>
                run(async () => {
                  await api('direct/preferences', 'PUT', {
                    background: !directState.data.backgroundOnly,
                  })
                  await directState.reload()
                })
              }
            >
              {directState.data.backgroundOnly ? '已开启' : '已关闭'}
              <i />
            </button>
          </section>
        )}
        {page === 1 && <Health direct={directState.data} refresh={refresh} />}
        {page === 1 && (
          <PlatformDirectory
            platforms={available}
            accounts={accounts}
            profiles={profiles.data.profiles}
            direct={directState.data.connections.filter((x) => !x.needsLogin).map((x) => x.network)}
            render={accountRow}
          />
        )}
        {page === 2 && (
          <div className="history">
            <Audit refresh={refresh} receipt={inspect} />
            {jobs.length > 0 && (
              <div className="ws ws-between history-filters">
                <div className="ws-row">
                  {Object.entries({
                    '': '全部',
                    public: '已公开',
                    accepted: '已接收',
                    drafted: '平台草稿',
                    unknown: '待核实',
                    failed: '未提交',
                  }).map(([value, label]) => (
                    <button
                      key={value}
                      className={historyFilter === value ? 'ws-selected' : ''}
                      aria-pressed={historyFilter === value}
                      onClick={() => filterHistory(value)}
                    >
                      {label} ({jobs.filter((j) => matchesHistory(j, value)).length})
                    </button>
                  ))}
                </div>
                <select
                  aria-label="筛选投递状态"
                  value={historyFilter}
                  onChange={(e) => filterHistory(e.target.value)}
                >
                  <option value="">全部状态</option>
                  <option value="public">已公开</option>
                  {Object.entries(status).map(([value, label]) => (
                    <option key={value} value={value}>
                      {value === 'verifying' ? '需扫码' : label}
                    </option>
                  ))}
                </select>
                <small>
                  已载入 {jobs.length} 条任务 ·
                  {jobs.flatMap((j) => j.deliveries).filter((x) => x.state === 'unknown').length}{' '}
                  条回执待核实
                </small>
              </div>
            )}
            {!jobs.length && (
              <section className="card empty">
                <Inbox size={42} />
                <h2>暂无发布记录</h2>
                <button className="link" onClick={() => setPage(0)}>
                  新建内容
                  <ChevronRight size={16} />
                </button>
              </section>
            )}
            {!!jobs.length && !visibleJobs.length && (
              <div className="card empty">
                已载入的任务中无匹配记录
                <button className="link" onClick={() => filterHistory('')}>
                  清除筛选
                </button>
              </div>
            )}
            {visibleJobs.map((job) => (
              <section className="card job" key={job.id}>
                <div className="job-head">
                  {job.draft.kind === 'photo' && job.draft.media.length > 0 ? (
                    <Photo id={job.draft.media[0]} />
                  ) : job.draft.cover ? (
                    <Photo id={job.draft.cover} />
                  ) : (
                    <span className="job-icon">
                      {job.draft.kind === 'video' ? <Video /> : <FileText />}
                    </span>
                  )}
                  <div>
                    <h2>
                      <em>{kinds[job.draft.kind]}</em>
                      {jobName(job.draft)}
                    </h2>
                    <p>
                      {time(job.created)} · {resultSummary(job)}
                    </p>
                  </div>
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
                {job.deliveries.map((x) => (
                  <div key={x.id ?? x.platform} className="result">
                    <Brand id={x.platform} />
                    <strong>{site(x.platform).name}</strong>
                    <span
                      className={
                        active(x)
                          ? 'pending'
                          : x.state === 'accepted'
                            ? 'ok'
                            : x.state === 'drafted'
                              ? 'draft-result'
                              : 'warn'
                      }
                    >
                      {x.visibility === 'public' ? '已公开' : status[x.state]}
                    </span>
                    <small>
                      {x.label && x.label !== '默认账号' ? x.label + ' · ' : ''}
                      {x.message}
                    </small>
                    {x.url && (
                      <a className="link" href={x.url} target="_blank" rel="noreferrer">
                        查看作品 ↗
                      </a>
                    )}
                    {x.id && (
                      <button className="link" onClick={() => inspect(x.id!)}>
                        回执详情
                      </button>
                    )}
                    {x.state === 'unknown' && x.manageUrl && (
                      <a className="link" href={x.manageUrl} target="_blank" rel="noreferrer">
                        核对作品管理
                        <ArrowUpRight size={14} />
                      </a>
                    )}
                    {x.state === 'forwarded' && (
                      <button
                        className="link"
                        disabled={busy}
                        onClick={() =>
                          run(async () => {
                            await api('jobs/' + job.id + '/sync/' + x.platform, 'POST')
                            await refresh()
                          })
                        }
                      >
                        查询回执
                      </button>
                    )}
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
                          登录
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
      {direct && (
        <DirectPanel
          initial={direct}
          history={page === 2}
          draft={d}
          media={media}
          close={() => {
            if (location.hash.startsWith('#direct/'))
              history.replaceState(null, '', location.pathname + location.search + pageHash(page))
            openDirect(undefined)
            void directState.reload()
          }}
        />
      )}
      {message && (
        <div className="toast" role="status">
          <Info size={18} />
          {message}
          <button aria-label="关闭提示" onClick={() => setMessage('')}>
            <X size={16} />
          </button>
        </div>
      )}
      {incoming && (
        <Panel
          title="当前稿件有未保存的修改"
          close={() => {
            if (!preserve.busy) requestLoad(undefined)
          }}
        >
          <p>载入后将替换当前{kinds[incoming.content.kind]}。已保存的版本和草稿不受影响。</p>
          {preserve.notice}
          <div className="ws-row">
            <button
              disabled={preserve.busy}
              onClick={() => {
                changeKind(incoming.content.kind)
                setPage(0)
                requestLoad(undefined)
              }}
            >
              返回当前编辑
            </button>
            <button disabled={preserve.busy} onClick={() => applyRevision(incoming)}>
              放弃修改并载入
            </button>
            <button
              className="ws-cta"
              disabled={preserve.busy}
              onClick={() =>
                preserve.run(async () => {
                  const k = incoming.content.kind
                  await api('documents', 'POST', {
                    content: drafts[k],
                    locks: versions[k]?.locks ?? [],
                    source: versions[k]?.source || '载入其他稿件前另存',
                  })
                  applyRevision(incoming)
                  toast('原编辑已另存到历史草稿，新稿件已载入')
                })
              }
            >
              另存并载入
            </button>
          </div>
        </Panel>
      )}
      {panel === 'save' && (
        <SaveRevision
          d={d}
          current={current}
          close={() => pop('')}
          done={(r) => {
            recovery.clear(kind)
            savedDrafts.current[kind] = d
            setVersions((v) => ({ ...v, [kind]: r }))
            pop('')
            bump((n) => n + 1)
            toast('稿件版本已保存')
          }}
        />
      )}
      {(panel === 'baidu' || managingDrive) && (
        <BaiduDrive
          initial={
            panel === 'baidu-share'
              ? 'share'
              : panel === 'baidu-backup'
                ? 'backup'
                : panel === 'baidu-open'
                  ? 'open'
                  : panel === 'baidu-oauth'
                    ? 'oauth'
                    : undefined
          }
          type={managingDrive ? 'library' : video ? 'video' : 'photo'}
          limit={managingDrive ? 30 : video ? 1 : article ? 10 : Math.max(0, maxPhotos - d.media.length)}
          maxBytes={
            managingDrive
              ? 2 * 1024 ** 3
              : video
                ? (bufferTargets.length ? 1 : 2) * 1024 ** 3
                : (photo && webSelected ? 16 : 20) * 1024 ** 2
          }
          items={managingDrive ? [] : mediaIds(d).flatMap((id) => media.filter((m) => m.id === id))}
          settings={backup}
          canAuto={!article && !managingDrive}
          distribute={
            managingDrive
              ? (files) => {
                  setDistribution(files)
                  pop('baidu-distribution')
                  bump((n) => n + 1)
                }
              : undefined
          }
          close={() => {
            pop('')
            if (managingDrive) bump((n) => n + 1)
          }}
          apply={(files) => {
            if (managingDrive) {
              pop('')
              bump((n) => n + 1)
              toast('已下载 ' + files.length + ' 个文件。在「内容发布 → 已上传文件」中选择使用。')
              return
            }
            setMedia((ms) => [...ms, ...files])
            if (article)
              update({
                body: [d.body, ...files.map((f) => '![插图](media:' + f.id + ')')]
                  .filter(Boolean)
                  .join('\n\n'),
              })
            else update({ media: [...(video ? [] : d.media), ...files.map((f) => f.id)] })
            pop('')
            toast('已从百度网盘导入 ' + files.length + ' 个文件')
          }}
        />
      )}
      {panel === 'baidu-distribution' && (
        <BaiduDistribution
          media={distribution}
          accounts={checkAccounts}
          allowStudio={!directState.data.backgroundOnly}
          close={() => {
            setDistribution([])
            pop('')
          }}
          done={() => {
            setDistribution([])
            pop('')
            filterHistory('')
            setPage(2)
            void refresh()
          }}
        />
      )}
      {panel === 'assets' && (
        <Assets
          d={d}
          close={() => pop('')}
          apply={(patch, m) => {
            setMedia((ms) => [...ms.filter((x) => x.id !== m.id), m])
            update(patch)
          }}
        />
      )}
      {panel === 'batch' && (
        <Batch
          immediate={immediateAccounts}
          d={d}
          revision={current?.id}
          close={() => {
            setImmediateAccounts(false)
            pop('')
          }}
          done={() => {
            setImmediateAccounts(false)
            pop('')
            setScheduled(false)
            setPage(4, true)
            void refresh()
          }}
        />
      )}
      {panel === 'profiles' && (
        <Profiles
          direct={(network) => {
            pop('')
            openDirect(network)
          }}
          close={() => {
            pop('')
            void profiles.reload()
          }}
        />
      )}
      {receipt && (
        <Delivery
          id={receipt}
          close={() => {
            inspect('')
            void refresh()
            void coverage.reload()
          }}
          refresh={() => Promise.all([refresh(), coverage.reload()])}
        />
      )}
      {connecting && site(connecting).provider === 'articleApi' && (
        <ArticleConnection
          id={connecting}
          close={() => setConnecting(undefined)}
          connect={async (input) => {
            const data = await api<{ accounts: Account[] }>(
              'platforms/' + connecting + '/login',
              'POST',
              input,
            )
            setAccounts(data.accounts)
            await profiles.reload()
            toast('已连接 ' + site(connecting).name)
          }}
        />
      )}
      {connecting && site(connecting).provider === 'buffer' && (
        <BufferConnection
          id={connecting}
          close={() => setConnecting(undefined)}
          list={(token) => api('platforms/' + connecting + '/channels', 'POST', { token })}
          connect={async (token, { channelId, organizationId, board }) => {
            const data = await api<{ accounts: Account[] }>(
              'platforms/' + connecting + '/login',
              'POST',
              { token, channelId, organizationId, board },
            )
            setAccounts(data.accounts)
            toast('已连接 ' + site(connecting).name)
          }}
        />
      )}
      {writing && (
        <Writer
          platform={writing}
          initial={d}
          accounts={checkAccounts}
          media={media}
          close={() => setWriting(undefined)}
          apply={(draft) => {
            update(draft)
            setWriting(undefined)
            toast('已应用到工作台')
          }}
        />
      )}
      {docs && (
        <Panel title="外部工具接入" close={() => setDocs(false)}>
          <Integration />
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
          <h3>身份验证</h3>
          <code>
            {previewInstance
              ? 'Bearer · ~/.easy-geo-preview/api-token'
              : 'Bearer · ~/.easy-geo/api-token'}
          </code>
        </Panel>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
