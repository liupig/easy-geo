import { adapters, publicChoices, type Platform } from './platforms/index.ts'
import { declarationDefaults } from './platforms/definition.ts'
import type { Group, Mode, NetworkField, Region } from './platforms/definition.ts'
export type { Platform } from './platforms/index.ts'
export {
  groups,
  regions,
  withTags,
  postText,
  type Group,
  type Mode,
  type Region,
} from './platforms/definition.ts'
export const { biliCategories, biliDeclarations, categories } = publicChoices
export const kinds = { video: '视频', photo: '图文', article: '文章', post: '动态' } as const
export type Kind = keyof typeof kinds

export function modeFor(id: Platform, kind: Kind): Mode {
  const format = adapters[id].formats[kind]
  if (!format) throw new Error('该平台不支持当前类型 ' + id)
  return format.mode ?? 'publish'
}
export const catalog = (Object.keys(adapters) as Platform[]).map((id) => {
  const { name, icon, group, region = 'cn', formats, provider = 'browser' } = adapters[id]
  const kinds = Object.keys(formats) as Kind[]
  const modes: Partial<Record<Kind, Mode>> = {}
  for (const k of kinds) modes[k] = modeFor(id, k)
  return { id, name, icon, group, region, kinds, modes, provider }
})
export const site = (id: Platform) => catalog.find((p) => p.id === id)!
export const supports = (id: Platform, kind: Kind) => site(id).kinds.includes(kind)
export const listPlatforms = (kind?: Kind, group?: Group, region?: Region) =>
  catalog.filter(
    (p) =>
      (!kind || p.kinds.includes(kind)) &&
      (!group || p.group === group) &&
      (!region || p.region === region),
  )
export type Account = {
  youtubeWeb?: string
  id: Platform
  state: 'offline' | 'opening' | 'connected' | 'expired'
  message: string
  updated: number
}
export type Media = { id: string; name: string; kind: 'video' | 'photo'; size: number }
export type Variant = {
  canonicalUrl?: string
  articleSlug?: string
  cover?: string
  articleAi?: string
  title?: string
  body?: string
  tags?: string[]
  summary?: string
  category?: string
  biliCategory?: string
  biliCover?: number
}
export type Draft = Partial<Record<NetworkField, string>> & {
  canonicalUrl?: string
  articleSlug?: string
  youtubeWeb?: string
  cover?: string
  articleAi?: string
  variants?: Partial<Record<Platform, Variant>>
  brief?: string
  summary?: string
  biliCover?: number
  kind: Kind
  title: string
  body: string
  tags: string[]
  media: string[]
  platforms: Platform[]
  original: boolean
  csdnDeclaration?: string
  category: string
  biliDeclaration?: string
  biliDynamicRules?: boolean
  biliCategory?: string
}
export const status = {
  queued: '排队中',
  preparing: '填写中',
  submitting: '提交中',
  verifying: '待扫码验证',
  accepted: '平台已接收',
  drafted: '已存平台草稿',
  forwarded: 'Buffer 处理中',
  rejected: '海外渠道发送失败',
  failed: '未提交',
  expired: '需重新登录',
  unknown: '待核实',
  canceled: '已取消',
}
export type Delivery = {
  id?: string
  label?: string
  workId?: string
  url?: string
  published?: number
  visibility?: string
  review?: string
  version?: number
  remoteId?: string
  manageUrl?: string
  platform: Platform
  state: keyof typeof status
  message: string
  updated: number
}
export type Job = { id: string; created: number; draft: Draft; deliveries: Delivery[] }
// Resolved driver order: primary media, platform cover, then distinct inline images.
import { inlineIds } from './workspace/format.ts'
export const mediaIds = (d: Draft) => [
  ...new Set([
    ...d.media,
    ...(d.cover ? [d.cover] : []),
    ...Object.values(d.variants ?? {}).flatMap((v) => (v.cover ? [v.cover] : [])),
    ...(d.kind === 'article'
      ? [d.body, ...Object.values(d.variants ?? {}).map((v) => v.body ?? '')].flatMap(inlineIds)
      : []),
  ]),
]
export const active = (d: Delivery) =>
  ['queued', 'preparing', 'submitting', 'verifying'].includes(d.state)
export const blank = (kind: Kind): Draft => ({
  kind,
  cover: undefined,
  variants: undefined,
  brief: undefined,
  biliCategory: undefined,
  biliDeclaration: kind === 'video' ? declarationDefaults.biliDeclaration : undefined,
  title: '',
  body: '',
  tags: [],
  platforms: [],
  media: [],
  original: kind === 'article' && declarationDefaults.original,
  csdnDeclaration: kind === 'article' ? declarationDefaults.csdnDeclaration : undefined,
  category: '',
})
