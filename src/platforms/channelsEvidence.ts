import type { Page } from 'playwright-core'
import { z } from 'zod'
import type { Draft } from '../catalog.ts'
import { withTags } from './definition.ts'
import { sleep } from './tools.ts'

export const channelsList = 'https://channels.weixin.qq.com/platform/post/list'
const endpoint =
  'https://channels.weixin.qq.com/micro/content/cgi-bin/mmfinderassistant-bin/post/post_list'
// The creator dashboard uses an opaque, sometimes two-part ID. It is not a URL.
export const channelsWorkId = z
  .string()
  .max(120)
  .regex(/^[\w-]+(?:\/[\w-]+)?$/)
const response = z.object({
  errCode: z.literal(0),
  data: z.object({
    totalCount: z.number().int().nonnegative().optional(),
    list: z.array(z.object({ objectId: channelsWorkId }).passthrough()).optional(),
  }),
})
const video = z.object({
  objectId: channelsWorkId,
  createTime: z.number().int().positive(),
  status: z.literal(1),
  desc: z.object({
    mediaType: z.literal(4),
    media: z.array(z.unknown()).min(1),
    shortTitle: z.array(z.object({ shortTitle: z.string() })).length(1),
    description: z.string(),
  }),
})
export function channelEntries(body: unknown) {
  const parsed = response.safeParse(body)
  if (!parsed.success) return
  const { list, totalCount } = parsed.data.data
  if (!list?.length && totalCount !== 0) return
  return list ?? []
}
type Entries = NonNullable<ReturnType<typeof channelEntries>>
const clean = (s: string) => s.normalize('NFKC').replace(/\s+/g, ' ').trim()

export function newChannelVideo(
  before: Entries,
  after: Entries,
  draft: Draft,
  started: number,
  now = Date.now(),
) {
  if (draft.kind !== 'video' || !draft.title.trim() || started > now || now - started > 300000) return
  const known = new Set(before.map((row) => row.objectId))
  const matches = after.filter((item) => {
    if (known.has(item.objectId)) return false
    const parsed = video.safeParse(item)
    if (!parsed.success) return false
    const { desc, createTime } = parsed.data
    return (
      createTime * 1000 >= started - 3000 &&
      createTime * 1000 <= now + 3000 &&
      clean(desc.shortTitle[0].shortTitle) === clean(draft.title) &&
      clean(desc.description) === clean(withTags(draft))
    )
  })
  if (matches.length === 1) return { workId: matches[0].objectId }
}

// Observe the dashboard's own response in the same account. Never replay a
// publish request, infer an ID from preview media, or treat a redirect as proof.
export async function readChannelList(page: Page) {
  const tab = await page.context().newPage()
  try {
    const response = tab
      .waitForResponse(
        (r) => {
          const url = new URL(r.url())
          return r.ok() && url.origin + url.pathname === endpoint && r.request().method() !== 'OPTIONS'
        },
        { timeout: 14000 },
      )
      .catch(() => undefined)
    const loaded = await tab.goto(channelsList, { waitUntil: 'domcontentloaded', timeout: 12000 })
    if (!loaded?.ok()) return
    const result = await response
    if (!result || !tab.url().startsWith('https://channels.weixin.qq.com/')) return
    return channelEntries(await result.json())
  } finally {
    await tab.close().catch(() => {})
  }
}

export async function channelsBaseline(page: Page, draft: Draft) {
  const before = await readChannelList(page).catch(() => undefined)
  if (!before) return
  return async (started: number, retry: boolean) => {
    for (const delay of retry ? [0, 4000, 9000] : [0]) {
      if (delay) await sleep(delay)
      const after = await readChannelList(page).catch(() => undefined)
      if (!after) return
      const found = newChannelVideo(before, after, draft, started)
      if (found) return found
    }
  }
}
