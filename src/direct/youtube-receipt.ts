import type { Page } from 'playwright-core'
import type { Context, Outcome } from './http.ts'
import { root, studioSignedOut, studioUploadDialog } from './web-sites.ts'
import { Problem } from '../workspace/errors.ts'
import { waitForStudio } from './youtube-login.ts'

const clean = (s: string) =>
  s
    .replace(/[\u200b\ufeff]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
const composer = (page: Page) => page.locator(studioUploadDialog).filter({ visible: true })
type ReviewContext = Pick<Context, 'd' | 'account' | 'begin' | 'record' | 'present'>
const postCards = 'ytd-backstage-post-renderer:visible'
function sameChannel(page: Page, owner: string, community: boolean) {
  const u = new URL(page.url())
  return community
    ? u.origin === 'https://www.youtube.com' &&
        u.pathname.replace(/\/$/, '') === '/channel/' + owner + '/posts'
    : u.origin === root.youtube &&
        (u.pathname === '/channel/' + owner || u.pathname.startsWith('/channel/' + owner + '/'))
}
export function uploadedVideo(text: string) {
  const ids = new Set(
    [
      ...text.matchAll(
        /https:\/\/(?:youtu\.be\/|(?:www\.)?youtube\.com\/(?:shorts\/|watch\?v=))([\w-]{11})(?![\w-])/g,
      ),
    ].map((m) => m[1]),
  )
  return ids.size === 1 ? [...ids][0] : undefined
}

async function posts(page: Page) {
  return page.locator(postCards).evaluateAll((cards) =>
    cards.slice(0, 12).map((card) => ({
      links: [
        ...new Set(
          Array.from(card.querySelectorAll<HTMLAnchorElement>('a[href*="/post/"]'), (a) => a.href),
        ),
      ],
      content: card.querySelector<HTMLElement>('#content-text')?.innerText || '',
      author: card.querySelector<HTMLElement>('#author-text')?.innerText || '',
      body: (card as HTMLElement).innerText,
      images: card.querySelectorAll('ytd-backstage-image-renderer').length,
    })),
  )
}
function postId(links: string[]) {
  const ids = new Set(
    links
      .map((href) => new URL(href))
      .filter((u) => u.origin === 'https://www.youtube.com')
      .map((u) => u.pathname.match(/^\/post\/(Ug[\w-]{12,80})\/?$/)?.[1])
      .filter(Boolean),
  )
  return ids.size === 1 ? [...ids][0] : undefined
}
export async function publicVideoRow(
  page: Page,
  owner: string,
  id: string,
  title: string,
  short: boolean,
) {
  if (!/^[\w-]{11}$/.test(id) || !clean(title)) return false
  const u = new URL(page.url())
  if (
    u.origin !== root.youtube ||
    u.pathname !== '/channel/' + owner + '/videos/' + (short ? 'short' : 'upload') ||
    (await studioSignedOut(page))
  )
    return false
  const row = page
    .locator('ytcp-video-row:visible')
    .filter({ has: page.locator('a[href*="/video/' + id + '/"]') })
  if ((await row.count()) !== 1) return false
  const lines = (await row.innerText({ timeout: 1500 })).split('\n').map(clean)
  const status = lines.findIndex((t) => /^(公开|公開|Public)$/i.test(t))
  return (
    status > 0 &&
    lines.slice(0, status).includes(clean(title)) &&
    !lines.some((t) =>
      /^(草稿|处理中|已屏蔽|私享|审核中|Draft|Processing|Blocked|Private|Unlisted)$/i.test(t),
    )
  )
}
function confirmed(ctx: ReviewContext, id: string): Outcome {
  ctx.record(id, 'https://www.youtube.com/' + (ctx.d.format === 'short' ? 'shorts/' : 'watch?v=') + id)
  return { state: 'accepted', message: '已在原频道的 Studio 列表核实视频编号、标题和公开状态。' }
}
// A deep link to /videos may render Studio's browser recommendation instead
// of the list. Enter through the verified channel navigation in the same tab.
export async function studioList(page: Page, owner: string, short: boolean) {
  await waitForStudio(page, owner)
  const nav = page
    .locator(
      'ytcp-navigation-drawer a[href*="/videos"],ytcp-side-nav a[href*="/videos"],#main-menu a[href*="/videos"]',
    )
    .filter({ visible: true })
  const path = '/channel/' + owner + '/videos/'
  const invalid = () => new Problem('无法核实原频道的作品列表，请先核对 Studio 记录。', 409)
  await nav.first().waitFor({ timeout: 6000 })
  if ((await nav.count()) !== 1) throw invalid()
  const target = new URL(await nav.evaluate((a) => (a as HTMLAnchorElement).href))
  if (target.origin !== root.youtube || target.pathname !== path + 'upload') throw invalid()
  await nav.click({ timeout: 5000 })
  const inList = (u: URL, kind: string) => u.origin === root.youtube && u.pathname === path + kind
  await page.waitForURL((u) => inList(u, 'upload'), { timeout: 10000 })
  if (short) {
    const shorts = page
      .locator('[role=tab]:visible,ytcp-tab:visible,tp-yt-paper-tab:visible')
      .filter({ hasText: /^\s*Shorts(?: 短视频)?\s*$/i })
    await shorts.click({ timeout: 9000 })
    await page.waitForURL((u) => inList(u, 'short'), { timeout: 10000 })
  }
  await page.locator('ytcp-video-row:visible').first().waitFor({ timeout: 10000 })
  if (!inList(new URL(page.url()), short ? 'short' : 'upload') || (await studioSignedOut(page)))
    throw invalid()
}

// Only reopen an existing, unpublished upload. Never select another file or
// submit in this path, even when the original editor has timed out.
export async function reopenStudioDraft(page: Page, ctx: ReviewContext, id: string) {
  const { d, account } = ctx
  const invalid = () => new Problem('未找到与原视频编号、标题、正文和素材一致的未发布草稿。', 409)
  if (
    !/^[\w-]{11}$/.test(id) ||
    !d.title ||
    d.assets.length !== 1 ||
    !['video', 'short'].includes(d.format)
  )
    throw invalid()
  await studioList(page, account.id, d.format === 'short')
  // A previous click may have succeeded even though the browser closed
  // before readback. Never open the editor or click again in that case.
  if (await publicVideoRow(page, account.id, id, d.title, d.format === 'short')) {
    const original = page
      .locator('ytcp-video-row:visible')
      .filter({ has: page.locator('a[href*="/video/' + id + '/"]') })
    if (d.text && !clean(await original.innerText()).includes(clean(d.text))) throw invalid()
    return confirmed(ctx, id)
  }
  const row = page
    .locator('ytcp-video-row:visible')
    .filter({ has: page.locator('img[src*="/' + id + '/"]'), hasText: d.title })
  await row.first().waitFor({ timeout: 8000 })
  if (
    (await row.count()) !== 1 ||
    !(await row.innerText()).split('\n').some((s) => /^(草稿|Draft)$/i.test(clean(s)))
  )
    throw invalid()
  await row.getByRole('button', { name: /^(编辑草稿|編輯草稿|Edit draft)$/i }).click({ timeout: 5000 })
  const box = composer(page)
  await box.locator('ytcp-video-info:visible').waitFor({ timeout: 12000 })
  const getText = (field: string) =>
    box.locator('#' + field + '-textarea [contenteditable=true]').innerText({ timeout: 4000 })
  const info = await box.locator('ytcp-video-info:visible').innerText()
  if (
    !sameChannel(page, account.id, false) ||
    uploadedVideo(info) !== id ||
    !d.assets[0].id ||
    !info.includes(d.assets[0].id) ||
    clean(await getText('title')) !== clean(d.title) ||
    clean(await getText('description')) !== clean(d.text)
  )
    throw invalid()
  return reviewYouTube(page, ctx, id)
}

async function checkStudio(page: Page, ctx: ReviewContext, id: string) {
  const tab = await page.context().newPage()
  try {
    const short = ctx.d.format === 'short',
      owner = ctx.account.id
    await tab.goto(root.youtube + '/', { waitUntil: 'domcontentloaded', timeout: 25000 })
    await studioList(tab, owner, short)
    return await publicVideoRow(tab, owner, id, ctx.d.title!, short)
  } finally {
    await tab.close().catch(() => {})
  }
}

// Observe only. No submit clicks. An upload, a saved draft and a closed dialog
// do not prove publication. Keep the original account and editor open for review.
export async function reviewYouTube(
  page: Page,
  ctx: ReviewContext,
  originalId?: string,
): Promise<Outcome> {
  const owner = ctx.account.id,
    community = ['photo', 'post'].includes(ctx.d.format)
  const original = community ? await posts(page) : []
  const before = new Set(original.map((p) => postId(p.links)))
  const until = Date.now() + 600000
  let interacted = false,
    done = false,
    videoId = originalId,
    ambiguous = false,
    checks = 0,
    nextCheck = 0
  ctx.begin()
  ctx.present?.(page, (finished) => {
    interacted = true
    done ||= !!finished
  })
  while (!page.isClosed() && Date.now() < until) {
    try {
      if (!sameChannel(page, owner, community)) break
      if (community && interacted) {
        const rows = await posts(page)
        const hits = rows.filter((p) => {
          const id = postId(p.links)
          return (
            id &&
            !before.has(id) &&
            clean(p.content) === clean(ctx.d.text) &&
            clean(p.body).includes(clean(ctx.account.label)) &&
            p.images === ctx.d.assets.length
          )
        })
        if (hits.length === 1 && sameChannel(page, owner, true)) {
          const id = postId(hits[0].links)!
          ctx.record(id, 'https://www.youtube.com/post/' + id)
          return { state: 'accepted', message: '已在原频道回读新社区帖，正文和配图数量一致。' }
        }
      } else if (!community) {
        const box = composer(page)
        const text = await box.innerText({ timeout: 550 }).catch(() => '')
        if (text.includes(ctx.d.title!)) {
          const info = await box
            .locator('ytcp-video-info:visible')
            .innerText({ timeout: 550 })
            .catch(() => '')
          const found = uploadedVideo(info)
          if (found && videoId && videoId !== found) ambiguous = true
          if (found) videoId = found
        }
        if (
          interacted &&
          videoId &&
          !ambiguous &&
          checks < 4 &&
          Date.now() > nextCheck &&
          (done ||
            !(await box.isVisible()) ||
            (await page
              .getByText(
                /^(视频发布时间|视频已发布|已发布视频|影片已發布|Video published|Video publish time|Shorts 短视频已发布|Short published)$/i,
              )
              .first()
              .isVisible()))
        ) {
          checks++
          nextCheck = Date.now() + 10000
          if (await checkStudio(page, ctx, videoId).catch(() => false)) {
            return confirmed(ctx, videoId)
          }
        }
      }
      await page.waitForTimeout(750)
    } catch {
      if (page.isClosed()) break
      await page.waitForTimeout(1200).catch(() => {})
    }
  }
  return {
    state: 'manual',
    message: '未确认本次 YouTube 作品，请先核对原频道的发布记录，避免重复上传。',
  }
}
