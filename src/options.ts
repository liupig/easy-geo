import type { Platform, Kind, Draft, Variant } from './catalog.ts'
import { modeFor } from './catalog.ts'
import { adapters } from './platforms/index.ts'
import { toutiaoTitleHint } from './platforms/toutiaoTitle.ts'
import { declarationDefaults, networkFields, type Field } from './platforms/definition.ts'
export type { Field } from './platforms/definition.ts'

export function specFor(id: Platform, kind: Kind, youtubeWeb = false) {
  const studio = id === 'youtube' && (youtubeWeb || kind !== 'video')
  const { name, group, region = 'cn', formats, provider = 'browser' } = adapters[id]
  const fmt = formats[kind]
  if (!fmt) throw new Error('该平台不支持当前类型 ' + id)
  const fields: Field[] = []
  if (kind !== 'post')
    fields.push({
      key: 'title',
      label: fmt.titleLabel ?? '标题',
      type: 'text',
      required: !(studio && kind === 'photo'),
      owner: 'ai',
      min: fmt.titleMin,
      max: fmt.titleMax ?? 100,
      ...(id === 'toutiao' && kind === 'article' ? { hint: toutiaoTitleHint } : {}),
    })
  if (fmt.bodyMax !== 0)
    fields.push({
      key: 'body',
      label: fmt.bodyLabel ?? (kind === 'video' ? '作品描述' : '正文'),
      type: 'longtext',
      owner: 'ai',
      required: (kind !== 'video' && !(studio && kind === 'photo')) || !!fmt.requireCaption,
      max: fmt.bodyMax ?? 100000,
    })
  if (
    fmt.tags === 'required' ||
    fmt.tags === 'optional' ||
    (kind !== 'article' && fmt.tags !== 'none')
  ) {
    fields.push({
      key: 'tags',
      label: fmt.tags === 'required' || kind === 'article' ? '标签' : '话题',
      type: 'tags',
      owner: 'ai',
      max: fmt.maxTags ?? 5,
      required: fmt.tags === 'required',
      hint:
        id === 'devto'
          ? '最多 4 个标签，仅限小写英文字母和数字'
          : '用字符串数组，每项最多 30 字，不加 #，不重复',
    })
  }
  fields.push(...(fmt.extra ?? []).filter((f) => !studio || f.key === 'youtubeType'))
  return {
    id,
    name,
    kind,
    group,
    region,
    provider,
    studio,
    mode: modeFor(id, kind),
    counting: fmt.counting,
    separateTitle: fmt.separateTitle,
    requireCaption: fmt.requireCaption,
    photoLimit: kind === 'photo' ? (fmt.photoLimit ?? 9) : undefined,
    forbidAngles: fmt.forbidAngles,
    maxVideoBytes: kind === 'video' ? (provider === 'buffer' && !studio ? 1 : 2) * 1024 ** 3 : undefined,
    style: fmt.style,
    cover: fmt.cover,
    media:
      kind === 'video'
        ? fmt.cover === 'optional'
          ? '1 个 MP4 或 MOV，可在独立稿设置横封面'
          : fmt.cover
            ? '1 个 MP4 或 MOV，另需 1 张横版 JPG 或 PNG 封面'
            : provider === 'buffer' && !studio
              ? '1 个 MP4 或 MOV，最大 1 GB'
              : '1 个 MP4 或 MOV'
        : kind === 'photo'
          ? (fmt.photoLimit === 1 ? '1 张' : '1 至 ' + (fmt.photoLimit ?? 9) + ' 张') +
            ' JPG 或 PNG' +
            (provider === 'buffer' ? '' : ' · 可从 Markdown 按顺序提取')
          : kind === 'article'
            ? provider === 'articleApi'
              ? 'Markdown 正文，插图仅支持已公开的 HTTPS 链接'
              : 'Markdown 正文插图 · 按原位置上传' + (fmt.cover ? ' · 可在独立稿设置单图封面' : '')
            : '不带附件',
    textLimit: fmt.textLimit,
    fields,
    unmanaged: fmt.unmanaged ?? [],
  }
}
export type Spec = ReturnType<typeof specFor>
export function variantErrors(spec: Spec, variant: Variant) {
  const errors: string[] = []
  for (const key of Object.keys(variant)) {
    if (key === 'cover' && spec.cover) continue
    if (!spec.fields.some((f) => f.key === key && f.owner !== 'user'))
      errors.push(spec.name + ' 不接受独立字段 ' + key)
  }
  return errors
}
// Fill missing choices without rewriting a saved per-post decision, including false.
export function applyDeclarationDefaults(
  input: Omit<Draft, 'original'> & { original?: boolean },
): Draft {
  const csdn = input.kind === 'article' && input.platforms.includes('csdn')
  const d = { ...input, original: input.original ?? (csdn && declarationDefaults.original) }
  if (d.kind === 'video' && d.platforms.includes('bilibili'))
    d.biliDeclaration ||= declarationDefaults.biliDeclaration
  if (csdn) d.csdnDeclaration ||= declarationDefaults.csdnDeclaration
  return d
}
// Projection is shared by the workbench, API preview and actual delivery/retry.
export function resolved(d: Draft, id: Platform): Draft {
  const { variants, brief, ...base } = d
  const merged = { ...base, ...variants?.[id], platforms: [id] }
  if (id !== 'youtube') delete merged.youtubeWeb
  const spec = specFor(id, d.kind, !!d.youtubeWeb)
  const keys = new Set(spec.fields.map((f) => f.key))
  for (const key of networkFields) if (!keys.has(key)) delete merged[key]
  if (
    !spec.cover ||
    (spec.cover === 'optional' &&
      !variants?.[id]?.cover &&
      !(d.platforms.length === 1 && d.platforms[0] === id))
  )
    delete merged.cover
  if (!keys.has('body')) merged.body = ''
  if (!keys.has('category')) merged.category = ''
  if (!keys.has('summary')) delete merged.summary
  if (!keys.has('articleAi')) delete merged.articleAi
  if (!keys.has('articleSlug')) delete merged.articleSlug
  if (!keys.has('canonicalUrl')) delete merged.canonicalUrl
  if (!keys.has('biliDeclaration')) {
    delete merged.biliDeclaration
    delete merged.biliCategory
    delete merged.biliCover
  }
  if (!keys.has('original')) merged.original = false
  if (!keys.has('biliDynamicRules')) delete merged.biliDynamicRules
  if (!keys.has('csdnDeclaration')) delete merged.csdnDeclaration
  if (!keys.has('tags')) merged.tags = []
  if (!keys.has('title')) merged.title = ''
  return applyDeclarationDefaults(merged)
}
