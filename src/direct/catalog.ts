// This registry is shared with the editor. It contains no credentials or server code.
export const typeNames = {
  short: 'Shorts 短视频',
  video: '视频',
  photo: '图片',
  gallery: '多图',
  carousel: '轮播',
  reel: 'Reels',
  story: 'Stories',
  post: '文字动态',
  group: '群组',
  thread: '串帖',
  document: '文档 PDF',
  link: '外链 Pin',
  update: '商家动态',
  event: '活动',
  offer: '优惠',
  note: '短文',
} as const
export type Format = keyof typeof typeNames
const social = ['post', 'photo', 'video', 'thread'] as const
export const formats = {
  youtube: ['short', 'video', 'post', 'photo'],
  tiktok: ['video', 'gallery'],
  instagram: ['photo', 'carousel', 'reel', 'story'],
  facebook: ['post', 'photo', 'video', 'group'],
  x: social,
  threads: social,
  linkedin: ['post', 'photo', 'video', 'document'],
  pinterest: ['photo', 'video', 'link'],
  bluesky: social,
  mastodon: social,
  googlebusiness: ['update', 'event', 'offer'],
  substack: ['note', 'photo', 'video'],
} as const satisfies Record<string, readonly Format[]>
export type Network = keyof typeof formats
const youtubeNames: Partial<Record<Format, string>> = {
  video: '普通视频',
  post: '社区文字帖',
  photo: '社区图片帖',
}
export function formatName(p: Network, f: Format) {
  return p === 'youtube' ? (youtubeNames[f] ?? typeNames[f]) : typeNames[f]
}
export function youtubeFormat(d: { kind: string; youtubeType?: string }): Format {
  if (d.kind === 'photo' || d.kind === 'post') return d.kind
  return d.youtubeType === 'Shorts' ? 'short' : 'video'
}
export const networks = Object.keys(formats) as Network[]
export type AssetKind = 'photo' | 'video' | 'document'
export type Source = 'local' | 'url'
export type Spec = { source: Source; accept: AssetKind[]; min: number; max: number }
export function mediaSpec(p: Network, f: Format, browser = false): Spec {
  const source =
    !browser &&
    (p === 'instagram' ||
      p === 'threads' ||
      p === 'googlebusiness' ||
      (p === 'tiktok' && f === 'gallery'))
      ? 'url'
      : 'local'
  const spec = (accept: AssetKind[], min: number, max: number): Spec => ({ source, accept, min, max })
  if (f === 'short' || f === 'video' || f === 'reel') return spec(['video'], 1, 1)
  if (f === 'document') return spec(['document'], 1, 1)
  if (f === 'gallery') return spec(['photo'], 1, 35)
  if (f === 'carousel') return spec(['photo', 'video'], 2, 10)
  if (f === 'story' || f === 'link') return spec(['photo', 'video'], 1, 1)
  if (f === 'group') return spec(['photo', 'video'], 0, 9)
  if (f === 'photo')
    return spec(
      ['photo'],
      1,
      (
        {
          youtube: 10,
          facebook: 10,
          x: 4,
          threads: 20,
          linkedin: 20,
          bluesky: 4,
          mastodon: 4,
          substack: 6,
        } as Partial<Record<Network, number>>
      )[p] ?? 1,
    )
  if (p === 'googlebusiness') return spec(['photo'], 0, 1)
  return spec([], 0, 0)
}
export type Creator = {
  privacy_level_options: string[]
  comment_disabled: boolean
  duet_disabled: boolean
  stitch_disabled: boolean
  max_video_post_duration_sec: number
}
export type Identity = { id: string; label: string; creator?: Creator; max?: number }
export function directTextLimit(p: Network, f: Format, identity?: Identity) {
  return {
    x: 280,
    bluesky: 300,
    mastodon: identity?.max ?? 500,
    threads: 500,
    instagram: 2200,
    tiktok: f === 'gallery' ? 4000 : 2200,
    linkedin: 3000,
    facebook: 5000,
    googlebusiness: 1500,
    youtube: 5000,
    pinterest: 500,
    substack: 10000,
  }[p]
}
export type Connection = {
  network: Network
  identity: Identity
  generation: string
  mode: 'api' | 'browser'
  needsLogin?: boolean
}
export type DirectState =
  | 'preparing'
  | 'sending'
  | 'accepted'
  | 'pending'
  | 'manual'
  | 'failed'
  | 'unknown'
  | 'partial'
  | 'drafted'
  | 'rejected'
export const states: Record<DirectState, string> = {
  preparing: '准备中',
  sending: '提交中',
  accepted: '平台已接收',
  pending: '平台处理中',
  manual: '待人工核实',
  failed: '未提交',
  unknown: '提交结果待核实',
  partial: '部分已提交',
  drafted: '已送入草稿箱',
  rejected: '平台拒绝',
}
export type DirectResult = {
  id: string
  network: Network
  format: Format
  label: string
  state: DirectState
  message: string
  ids: string[]
  url?: string
  updated: number
}
export type Overview = {
  editors?: { id: string; network: Network; format: Format; label: string; expires: number }[]
  backgroundOnly?: boolean
  backgroundLocked?: boolean
  youtubeLogin?: {
    phase: 'waiting' | 'checking' | 'error'
    message: string
    canRetry?: boolean
    reconnect?: boolean
    generation?: string
  }
  xLogin?: Overview['youtubeLogin']
  connections: Connection[]
  results: DirectResult[]
  oauth: Partial<Record<Network, string>>
  instance: string
  choices?: Partial<Record<Network, { request: string; accounts: Identity[] }>>
}
export function useBrowser(p: Network, f: Format) {
  return p === 'substack' || f === 'group' || (p === 'youtube' && (f === 'post' || f === 'photo'))
}
export type BrowserSite = Exclude<Network, 'mastodon'>
export function webSupported(p: Network): p is BrowserSite {
  return p !== 'mastodon'
}
export function loginMethod(p: Network, f: Format, oauth: Overview['oauth']) {
  if (!useBrowser(p, f) && oauth[p]) return 'oauth'
  return webSupported(p) ? 'browser' : 'unavailable'
}
export function directAccount(p: Network, f: Format, connections: Connection[]) {
  const matching = connections.filter((x) => x.network === p && !x.needsLogin)
  return (
    (!useBrowser(p, f) && matching.find((x) => x.mode === 'api')) ||
    matching.find((x) => x.mode === 'browser')
  )
}
export const needsTitle = (p: Network, f: Format) =>
  (p === 'youtube' && (f === 'video' || f === 'short')) ||
  p === 'pinterest' ||
  f === 'event' ||
  f === 'offer' ||
  f === 'gallery' ||
  f === 'document'
export type DirectAsset = { id?: string; url?: string; kind: AssetKind; name?: string }
export type DirectDraft = {
  format: Format
  text: string
  title?: string
  assets: DirectAsset[]
  link?: string
  board?: string
  group?: string
  start?: string
  end?: string
  coupon?: string
  privacy?: string
  children?: boolean
  ai?: boolean
  brand?: 'none' | 'self' | 'paid'
  comments?: boolean
  duet?: boolean
  stitch?: boolean
  inbox?: boolean
  consent?: boolean
  coverUrl?: string
}
export const segments = (d: DirectDraft) =>
  d.format === 'thread' ? d.text.split(/\r?\n---\r?\n/).map((t) => t.trim()) : [d.text.trim()]
