import { existsSync } from 'node:fs'
import { z } from 'zod'
import { networkFields } from '../platforms/definition.ts'
import {
  catalog,
  applyDeclarationDefaults,
  mediaIds,
  issues,
  specFor,
  supports,
  variantErrors,
  type Draft,
  type Platform,
} from '../shared.ts'
import { Problem, type Store } from '../store.ts'
import { platform } from './context.ts'
export const contentKind = z.enum(['video', 'photo', 'article', 'post'])
const tags = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .max(30)
      .regex(/^[^,#，\n]+$/),
  )
  .max(10)
const overrides = z.strictObject({
  canonicalUrl: z.string().trim().max(2048).optional(),
  articleSlug: z.string().trim().max(96).optional(),
  cover: z.uuid().optional(),
  articleAi: z.string().max(32).optional(),
  title: z.string().trim().max(100).optional(),
  body: z.string().max(100000).optional(),
  tags: tags.optional(),
  category: z.string().max(32).optional(),
  summary: z.string().trim().max(120).optional(),
  biliCategory: z.string().max(32).optional(),
  biliCover: z.number().int().min(1).max(5).optional(),
})
const schema = z.strictObject({
  ...(Object.fromEntries(networkFields.map((k) => [k, z.string().trim().max(50).optional()])) as Record<
    (typeof networkFields)[number],
    z.ZodOptional<z.ZodString>
  >),
  kind: contentKind,
  youtubeWeb: z.uuid().optional(),
  title: z.string().trim().max(100).default(''),
  body: z.string().max(100000).default(''),
  tags: tags.default([]),
  media: z.array(z.uuid()).max(10).default([]),
  cover: z.uuid().optional(),
  platforms: z.array(platform).max(catalog.length).default([]),
  original: z.boolean().optional(),
  csdnDeclaration: z.string().trim().max(64).optional(),
  category: z.string().max(32).default(''),
  biliDeclaration: z.string().max(32).optional(),
  biliDynamicRules: z.boolean().optional(),
  biliCategory: z.string().max(32).optional(),
  brief: z.string().max(5000).optional(),
  variants: z.partialRecord(platform, overrides).optional(),
})
export function draft(body: unknown): Draft {
  const d = schema.parse(body)
  for (const group of [d.media, d.platforms, d.tags]) {
    if (new Set(group).size !== group.length) throw new Problem('平台、素材和标签均不可重复')
  }
  if (d.media.length > 9 && !(d.kind === 'photo' && d.youtubeWeb)) throw new Problem('最多上传 9 张图片')
  if (d.youtubeWeb && !d.platforms.includes('youtube')) throw new Problem('网页频道不在投稿目标中')
  for (const id of d.platforms)
    if (!supports(id, d.kind)) throw new Problem('该平台不支持当前类型 ' + id)
  if (d.cover && !d.platforms.some((id) => specFor(id, d.kind).cover === 'required'))
    throw new Problem('当前目标不接受单独封面')
  for (const id of Object.keys(d.variants ?? {}) as Platform[]) {
    if (!d.platforms.includes(id)) throw new Problem('独立文案包含未选择的平台 ' + id)
    const invalid = variantErrors(specFor(id, d.kind), d.variants![id]!)
    if (invalid.length) throw new Problem(invalid.join('，'))
  }
  return applyDeclarationDefaults(d)
}

export const validator = (store: Store) => (d: Draft) =>
  issues(
    d,
    store.accounts().map((a) =>
      a.id === 'youtube' && d.youtubeWeb
        ? {
            ...a,
            youtubeWeb:
              store.ledger.account('youtube', store.ledger.youtubeSlot(d.youtubeWeb)).generation ??
              undefined,
          }
        : a,
    ),
    store.media(mediaIds(d)).filter((m) => existsSync(store.file(m.id))),
  )
