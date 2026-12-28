import type { Page } from 'playwright-core'
import { articleLink, fromWork } from '../workspace/work-link.ts'
import type { WorkLink } from '../workspace/contracts.ts'
import { sleep } from './tools.ts'

export const articleLists = {
  zhihu: 'https://www.zhihu.com/creator/manage/creation/article',
  toutiao: 'https://mp.toutiao.com/profile_v4/graphic/articles',
}
type Site = keyof typeof articleLists
type Entry = {
  title: string
  url: string
  time: string
  accepted: boolean
  reviewing?: boolean
}
const clean = (s: string) => s.normalize('NFKC').replace(/\s+/g, ' ').trim()

// Read only the work cards, never the draft list, suggested content or editor text.
export async function readArticleList(page: Page, site: Site): Promise<Entry[] | undefined> {
  const list = await page.context().newPage()
  try {
    const url = articleLists[site]
    const response = await list.goto(url, { waitUntil: 'domcontentloaded', timeout: 12000 })
    if (!response?.ok()) return
    const cards = list
      .locator(site === 'zhihu' ? '.CreationManage-CreationCard' : '.article-card')
      .filter({ visible: true })
    const empty = list
      .getByText(/^(?:暂无(?:作品|文章|内容|数据)|(?:你|您)?还没有发布过?文章)[。！]?$/)
      .filter({ visible: true })
    await cards.or(empty).first().waitFor({ state: 'visible', timeout: 6000 })
    if (new URL(list.url()).origin + new URL(list.url()).pathname !== url) return
    if (
      await list
        .getByText(/^(请先登录|扫码登录|请完成安全验证|登录后查看)$/)
        .first()
        .isVisible()
    )
      return
    if (!(await cards.count())) return (await empty.count()) ? [] : undefined
    const entries = await cards.evaluateAll(
      (rows, site) =>
        rows.map((row) => {
          const zh = site === 'zhihu'
          const title = row.querySelector<HTMLElement>(zh ? '.CreationCardTitle-wrapper' : 'a.title')
          const anchor = zh ? title?.closest('a') : title
          const url = (anchor as HTMLAnchorElement | null)?.href || ''
          const text = (row as HTMLElement).innerText
          const time = zh
            ? (anchor?.innerText || '')
                .replace(title?.innerText || '', '')
                .match(/发布于\s*(?:刚刚|\d+\s*(?:秒|分钟)前)/)?.[0] || ''
            : row.querySelector<HTMLElement>('.create-time')?.innerText || ''
          const labels = Array.from(row.querySelectorAll<HTMLElement>('.byte-tag'), (el) =>
            el.innerText.trim(),
          )
          const state = zh ? !!time : labels.some((label) => /^(已发布|审核中|已推荐)$/.test(label))
          return {
            title: title?.innerText.trim() || '',
            url,
            time,
            reviewing: labels.includes('审核中'),
            accepted: state && !/^(?:未发布|草稿|发布失败|审核未通过|未通过|已撤回|已删除)$/m.test(text),
          }
        }),
      site,
    )
    return entries.some((entry) => entry.title) ? entries : undefined
  } finally {
    await list.close().catch(() => {})
  }
}

function work(site: Site, value: string) {
  const item =
    site === 'toutiao' && /^https:\/\/www\.toutiao\.com\/item\/(\d+)\/?(?:\?[^#]*)?$/.exec(value)
  return item ? fromWork(site, item[1]) : articleLink(site, value)
}

function timely(site: Site, time: string, start: number, now: number) {
  if (site === 'zhihu') {
    const relative = /^发布于\s*(?:(刚刚)|(\d+)\s*(秒|分钟)前)$/.exec(time.trim())
    if (!relative) return false
    const age = relative[1] ? 0 : Number(relative[2]) * (relative[3] === '分钟' ? 60000 : 1000)
    return age <= now - start + 5000
  }
  // Toutiao shows China local time with minute precision, regardless of the host timezone.
  const match = /^(?:\d{4}-)?(\d\d-\d\d \d\d:\d\d)$/.exec(time.trim())
  if (!match) return false
  for (let t = start - (start % 60000); t <= now; t += 60000) {
    const local = new Date(t + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ')
    if (local === time.trim() || local.slice(5) === time.trim()) return true
  }
  return false
}

export function newArticle(
  site: Site,
  title: string,
  before: Entry[],
  after: Entry[],
  start: number,
  now = Date.now(),
): WorkLink | 'pending' | undefined {
  if (!clean(title) || start > now || now - start > 5 * 60000) return
  const oldIds = new Set(before.flatMap((entry) => work(site, entry.url)?.workId ?? []))
  // A draft or pending item can acquire a public URL while the list is open.
  if (before.some((entry) => clean(entry.title) === clean(title) && !work(site, entry.url))) return
  const matches = after.filter(
    (entry) => clean(entry.title) === clean(title) && !oldIds.has(work(site, entry.url)?.workId || ''),
  )
  if (matches.length !== 1) return
  const entry = matches[0]
  if (!entry.accepted || !timely(site, entry.time, start, now)) return
  // Toutiao only supplies a private preview during moderation. Never store that
  // address as a public work link or infer an ID from its query parameters.
  if (
    site === 'toutiao' &&
    entry.reviewing &&
    /^https:\/\/mp\.toutiao\.com\/profile_v4\/graphic\/preview(?:[?#]|$)/.test(entry.url) &&
    !before.some((row) => clean(row.title) === clean(title))
  )
    return 'pending'
  return work(site, entry.url)
}

export async function articleBaseline(page: Page, site: Site, title: string) {
  const before = await readArticleList(page, site).catch(() => undefined)
  if (!before) return
  return async (started: number, retry: boolean) => {
    for (const delay of retry ? [300, 2500, 6000] : [0]) {
      if (delay) await sleep(delay)
      const after = await readArticleList(page, site).catch(() => undefined)
      if (!after) break
      const found = newArticle(site, title, before, after, started)
      if (found) return found
    }
  }
}
