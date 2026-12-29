import { specFor, type Draft, type Platform } from '../../src/shared.ts'
import { networkFields } from '../../src/platforms/definition.ts'

export function selectedDraft(d: Draft, platforms: Platform[]) {
  const variants = { ...d.variants }
  for (const id of d.platforms) if (!platforms.includes(id)) delete variants[id]
  const cover = platforms.some((id) => specFor(id, d.kind).cover === 'required') ? d.cover : undefined
  const next = { ...d, platforms, variants, cover }
  if (!platforms.includes('youtube')) delete next.youtubeWeb
  const fields = new Set(platforms.flatMap((p) => specFor(p, d.kind).fields.map((f) => f.key)))
  for (const key of networkFields) if (!fields.has(key)) delete next[key]
  return next
}
