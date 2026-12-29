import type { Draft, Kind, Variant } from '../catalog.ts'
import type { Adapter } from './tools.ts'

export const groups = {
  video: '视频创作',
  community: '社交与社区',
  media: '媒体资讯',
  tech: '技术写作',
} as const
export const regions = { cn: '国内', global: '海外' } as const
export type Region = keyof typeof regions
export type Group = keyof typeof groups
export type Mode = 'publish' | 'draft'
export const networkFields = [
  'youtubeCategory',
  'youtubeType',
  'youtubePrivacy',
  'youtubeAudience',
  'youtubeAI',
  'tiktokAI',
  'tiktokBrand',
  'instagramAI',
] as const
export type NetworkField = (typeof networkFields)[number]
export const declarationDefaults = {
  biliDeclaration: '内容无需标注',
  original: true,
  csdnDeclaration: '无声明',
} as const
export type Field = {
  key: keyof Variant | keyof typeof declarationDefaults | NetworkField | 'biliDynamicRules'
  label: string
  type: 'text' | 'longtext' | 'tags' | 'choice' | 'boolean' | 'number'
  owner: 'ai' | 'user' | 'setting'
  required?: boolean
  defaultValue?: string | boolean
  min?: number
  max?: number
  choices?: readonly string[]
  hint?: string
  formLabel?: string
  placeholder?: string
}
export type Format = {
  style: string
  mode?: Mode
  titleMax?: number
  titleMin?: number
  titleLabel?: string
  bodyMax?: number
  bodyLabel?: string
  textLimit?: number
  tags?: 'required' | 'optional' | 'none'
  maxTags?: number
  extra?: Field[]
  unmanaged?: string[]
  cover?: 'required' | 'optional'
  photoLimit?: number
  separateTitle?: boolean
  requireCaption?: boolean
  counting?: 'utf16' | 'codepoint' | 'bluesky' | 'x' | 'linkedin' | 'instagram' | 'mastodon'
  forbidAngles?: boolean
}
type Descriptor = {
  name: string
  icon: string
  group: Group
  region?: Region
  formats: Partial<Record<Kind, Format>>
}
export type PlatformModule = Descriptor & Adapter & { provider?: 'browser' }
export type ArticleModule = Descriptor & {
  provider: 'articleApi'
  url: string
  manageUrl?: string
}
export type BufferModule = Descriptor & {
  provider: 'buffer'
  service: string
  metadata?: (draft: Draft, board?: string) => Record<string, unknown>
}
export function overseas(
  id: string,
  name: string,
  group: Group,
  formats: Descriptor['formats'],
  metadata?: BufferModule['metadata'],
  service = id,
): BufferModule {
  return {
    provider: 'buffer',
    group,
    region: 'global',
    service,
    name,
    icon: id + '.svg',
    formats,
    metadata,
  }
}
export function requiredChoice(key: NetworkField, label: string, choices: readonly string[]): Field {
  return { key, label, choices, owner: 'user', type: 'choice', required: true }
}
export function disclosure(key: NetworkField, site: string) {
  return requiredChoice(key, site + ' AI 内容声明', ['含 AI 生成内容', '不含 AI 生成内容'])
}
export const withTags = (d: Draft) => [d.body, ...d.tags.map((t) => '#' + t)].filter(Boolean).join(' ')
export const postText = (d: Draft) => [d.title, withTags(d)].filter(Boolean).join('\n')
