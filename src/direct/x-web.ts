import type { Page, Locator } from 'playwright-core'
import { Problem } from '../workspace/errors.ts'
import { ProfileLogin, type StudioRuntime } from './profile-login.ts'
import { segments, type Identity } from './catalog.ts'
import type { Context, Outcome } from './http.ts'
import { root, StudioSignInRequired } from './web-sites.ts'

// Only the signed-in account's own navigation can supply a handle.
// Links in the feed or in a public profile do not establish ownership.
export async function readXAccount(page: Page): Promise<Identity | undefined> {
  const url = new URL(page.url())
  if (url.origin !== root.x || !/^\/(?:home|compose\/post)\/?$/.test(url.pathname)) return
  const profile = page
    .locator(
      'header a[data-testid="AppTabBar_Profile_Link"], nav a[data-testid="AppTabBar_Profile_Link"]',
    )
    .filter({ visible: true })
  if ((await profile.count()) !== 1) return
  const href = await profile.getAttribute('href', { timeout: 1000 })
  if (!href) return
  const u = new URL(href, root.x)
  const handle = u.pathname.match(/^\/([a-zA-Z0-9_]{1,15})\/?$/)?.[1]
  if (
    u.origin !== root.x ||
    !handle ||
    /^(i|home|login|signup|explore|messages|settings|compose|notifications|search)$/i.test(handle)
  )
    return
  const switcher = page
    .locator('header [data-testid="SideNav_AccountSwitcher_Button"]')
    .filter({ visible: true })
  if ((await switcher.count()) !== 1) return
  const names = (await switcher.innerText({ timeout: 1000 }))
    .split(/\s+/)
    .filter((t) => /^@[\w]{1,15}$/.test(t))
  const id = handle.toLowerCase()
  if (names.length && names.at(-1)!.toLowerCase() !== '@' + id) return
  return { id, label: '@' + handle }
}

export async function waitForX(page: Page, expected?: string) {
  // Short desktop windows collapse the signed-in profile link into "More".
  // Restore the full navigation without weakening either identity check.
  const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  if (size.width < 1280 || size.height < 900) {
    await page.setViewportSize({
      width: Math.max(size.width, 1440),
      height: Math.max(size.height, 980),
    })
  }
  const deadline = Date.now() + 35000
  let last: string | undefined
  while (!page.isClosed() && Date.now() < deadline) {
    const url = new URL(page.url())
    if (url.origin !== root.x) throw new Problem('未到达 X 官网，请检查网络或完成官网验证。', 422)
    if (
      /^\/(?:i\/flow\/|i\/jf\/onboarding\/|login\b|account\/access\b|logout\b)/.test(url.pathname) ||
      (await page
        .locator('[data-testid="loginButton"]:visible, input[autocomplete="username"]:visible')
        .first()
        .isVisible())
    )
      throw new StudioSignInRequired('未登录 X 或需要再次验证。请在专用窗口进入 X 首页后再关窗。')
    const account = await readXAccount(page).catch(() => undefined)
    if (account && account.id === last) {
      if (expected && account.id !== expected)
        throw new StudioSignInRequired('当前 X 账号与已连接的账号不一致，已停止操作。请登录原账号。')
      return account
    }
    last = account?.id
    await page.waitForTimeout(650)
  }
  throw new Problem('未能在 X 首页核对本人账号。请确认网络正常，并在专用窗口完成登录和验证。', 422)
}

export class XLogin extends ProfileLogin {
  constructor(dataDir: string, runtime?: StudioRuntime) {
    super(dataDir, 'x', waitForX, runtime)
  }
}

const clean = (s: string) =>
  s
    .replace(/\u200b/g, '')
    .replace(/\s+/g, ' ')
    .trim()
const editorSelector =
  '[contenteditable="true"][data-testid^="tweetTextarea_"],[data-testid^="tweetTextarea_"] [contenteditable="true"]'
const attachments =
  '[data-testid="attachments"], [data-testid="removeMedia"], [data-testid="removeMediaButton"], [data-testid="mediaPreview"]'

async function currentOwner(page: Page, ctx: Context) {
  if ((await readXAccount(page))?.id !== ctx.account.id)
    throw new StudioSignInRequired('无法确认原 X 账号，已停止操作。请重新核对账号。')
}

async function one(el: Locator, what: string, timeout = 12000) {
  const visible = el.filter({ visible: true })
  await visible
    .first()
    .waitFor({ timeout })
    .catch(() => {})
  if ((await visible.count()) !== 1) throw new Problem('未找到唯一的 X ' + what + '，已停止操作。', 422)
  return visible.first()
}

async function checkMedia(dialog: Locator, ctx: Context) {
  const count = ctx.files.length
  if (!count) {
    if (await dialog.locator(attachments).count()) throw new Problem('X 出现了额外的附件，已停止操作。')
    return
  }
  const isVideo = ctx.d.format === 'video'
  const controls = dialog
    .locator(
      '[data-testid="removeMedia"],[data-testid="removeMediaButton"],[aria-label="Remove media"],[aria-label="移除媒体"]',
    )
    .filter({ visible: true })
  const progress = dialog.locator(
    '[data-testid="attachments"] [role="progressbar"]:visible,[data-testid="attachments"] [aria-busy="true"]:visible',
  )
  const previews = dialog.locator(
    isVideo
      ? 'video,[data-testid="videoPlayer"],[data-testid="videoComponent"]'
      : '[data-testid="attachments"] img[src^="blob:"], [data-testid="attachments"] img[src*="twimg.com/media"], [data-testid="attachments"] [data-testid="mediaPreview"]',
  )
  const until = Date.now() + (isVideo ? 210000 : 65000)
  while (!dialog.page().isClosed() && Date.now() < until) {
    if (!(await dialog.isVisible())) throw new Problem('X 编辑器已关闭，无法核对附件。')
    const n = (await controls.count()) || (await previews.count())
    if (n === count && !(await progress.count())) return
    await dialog.page().waitForTimeout(400)
  }
  throw new Problem('X 未显示全部附件或仍在处理，已停止提交。', 422)
}

export async function prepareX(page: Page, ctx: Context) {
  await currentOwner(page, ctx)
  const opener = await one(
    page.locator('header [data-testid="SideNav_NewTweet_Button"],header a[href="/compose/post"]'),
    '发帖入口',
  )
  await opener.click()
  const dialog = await one(
    page.locator('[role="dialog"]').filter({ has: page.locator(editorSelector) }),
    '发帖窗口',
  )
  const fields = dialog.locator(editorSelector).filter({ visible: true })
  if (
    new URL(page.url()).pathname !== '/compose/post' ||
    (await fields.count()) !== 1 ||
    clean(await fields.first().innerText()) ||
    (await dialog
      .locator(attachments + ',article,[data-testid="tweet"],[data-testid="pollWrapper"]')
      .count())
  )
    throw new Problem('X 当前不是空白新帖或已存在草稿，已停止，避免覆盖或混入内容。')
  const parts = segments(ctx.d)
  for (const [index, part] of parts.entries()) {
    if (index) {
      const add = await one(
        dialog.locator(
          '[data-testid="addButton"],[data-testid="addTweetButton"],[aria-label="Add post"],[aria-label="添加帖子"]',
        ),
        '添加下一条按钮',
      )
      await add.click()
      await fields
        .nth(index)
        .waitFor({ timeout: 6500 })
        .catch(() => {})
    }
    const field = fields.nth(index)
    if ((await fields.count()) !== index + 1 || clean(await field.innerText()))
      throw new Problem('X 串帖编辑框与预期不一致，已停止。')
    if (part) {
      await field.click()
      await page.keyboard.insertText(part)
      if (clean(await field.innerText()) !== clean(part)) throw new Problem('X 正文回读不一致，已停止。')
    }
  }
  if (ctx.files.length) {
    await currentOwner(page, ctx)
    const input = dialog.locator('input[type="file"][data-testid="fileInput"]:not(:disabled)')
    if ((await input.count()) !== 1 || ctx.files.length !== ctx.d.assets.length)
      throw new Problem('未找到唯一的 X 附件入口或文件数量不符。')
    await input.setInputFiles(
      ctx.files.map((f) => f.path),
      { timeout: 120000 },
    )
  }
  await checkMedia(dialog, ctx)
  const submit = await one(dialog.locator('[data-testid="tweetButton"]'), '发帖按钮')
  await submit.click({ trial: true, timeout: 90000 }).catch(() => {
    throw new Problem('X 发帖按钮不可用，请检查媒体、字数及账号状态。')
  })
  await currentOwner(page, ctx)
  if (
    (await fields.count()) !== parts.length ||
    (await fields.allInnerTexts()).some((s, i) => clean(s) !== clean(parts[i]))
  )
    throw new Problem('X 待发正文与原稿不一致，已停止。')
  return { dialog, submit }
}

export function xStatus(link: string, owner: string) {
  let url: URL
  try {
    url = new URL(link, root.x)
  } catch {
    return
  }
  if (url.origin !== root.x || url.username || url.password) return
  const match = /^\/([\w]{1,15})\/status\/(\d{10,22})\/?$/.exec(url.pathname)
  if (!match || ![owner.toLowerCase(), 'i'].includes(match[1].toLowerCase())) return
  return match[2]
}

// A success notification can be transient. Inspect the author's own permalink
// and its rendered content, never treat a vanished dialog as a receipt.
export async function renderedXPosts(page: Page, owner: string) {
  if (new URL(page.url()).origin !== root.x) return []
  const rows = await page.locator('article[data-testid="tweet"]').evaluateAll((items) =>
    items.map((item) => {
      const time = item.querySelector('time')
      const text = item.querySelector<HTMLElement>('[data-testid="tweetText"]')
      const body = text?.cloneNode(true) as HTMLElement | undefined
      if (body) {
        for (const br of body.querySelectorAll('br')) br.replaceWith('\n')
        for (const img of body.querySelectorAll<HTMLImageElement>('img[alt]')) img.replaceWith(img.alt)
        for (const link of body.querySelectorAll('a')) {
          const url = link.getAttribute('title')
          if (url && /^https?:\/\//.test(url)) link.replaceWith(url)
        }
      }
      return {
        href:
          time?.closest('a')?.href ||
          Array.from(item.querySelectorAll<HTMLAnchorElement>('a[href*="/status/"]')).find((a) =>
            a.querySelector('time'),
          )?.href ||
          '',
        date: time?.getAttribute('datetime') || '',
        card: item.querySelector<HTMLAnchorElement>(
          '[data-testid="card.wrapper"] a[href^="https://t.co/"]',
        )?.href,
        text: body?.textContent || '',
        photos: new Set(
          Array.from(item.querySelectorAll<HTMLAnchorElement>('a[href*="/photo/"]')).map(
            (a) => a.pathname,
          ),
        ).size,
        video: !!item.querySelector('video,[data-testid="videoPlayer"],[data-testid="videoComponent"]'),
      }
    }),
  )
  return rows.flatMap((r) => {
    const id = xStatus(r.href, owner)
    if (!id || new URL(r.href).pathname.toLowerCase() !== '/' + owner.toLowerCase() + '/status/' + id)
      return []
    return [{ ...r, id, url: root.x + '/' + owner + '/status/' + id }]
  })
}

// X can remove the final URL from the rendered text and display it as a card.
// Resolve only X's short URL. Never follow the redirect or send account credentials.
export async function xCardDestination(short: string, request: typeof fetch = fetch) {
  if (!/^https:\/\/t\.co\/[A-Za-z0-9]{1,40}$/.test(short)) return
  try {
    const response = await request(short, {
      redirect: 'manual',
      credentials: 'omit',
      signal: AbortSignal.timeout(8000),
    })
    await response.body?.cancel()
    const location = response.headers.get('location')
    if (response.status < 300 || response.status >= 400 || !location) return
    const dest = new URL(location)
    if (['http:', 'https:'].includes(dest.protocol) && !dest.username && !dest.password) return dest.href
  } catch {
    return
  }
}

export async function matchesXText(
  row: { text: string; card?: string },
  part: string,
  resolve: (short: string) => Promise<string | undefined> = xCardDestination,
) {
  const text = clean(row.text)
  if (text === clean(part)) return true
  const link = part.trim().match(/(?:^|\s)(https?:\/\/[^\s]+)$/)
  if (!link || !row.card || text !== clean(part.slice(0, link.index))) return false
  try {
    return (await resolve(row.card)) === new URL(link[1]).href
  } catch {
    return false
  }
}

export async function verifyXReceipt(
  page: Page,
  ctx: Pick<Context, 'account' | 'd' | 'record'>,
  since: number,
  status?: string,
  latest = Date.now() + 30000,
): Promise<Outcome> {
  const owner = ctx.account.id
  const parts = segments(ctx.d)
  const proof = await page.context().newPage()
  const profile = root.x + '/' + owner
  const target = status ? profile + '/status/' + status : profile
  const hits = new Map<number, { id: string; url: string }>()
  const cards = new Map<string, Promise<string | undefined>>()
  const resolve = (short: string) => {
    if (!cards.has(short)) cards.set(short, xCardDestination(short))
    return cards.get(short)!
  }
  try {
    await proof.goto(target, { waitUntil: 'domcontentloaded', timeout: 45000 })
    const deadline = Date.now() + 24000
    while (Date.now() < deadline && !proof.isClosed()) {
      const url = new URL(proof.url())
      if (url.origin !== root.x || url.pathname.toLowerCase() !== new URL(target).pathname.toLowerCase())
        break
      const rows = await renderedXPosts(proof, owner)
      const used = new Set<string>()
      for (const [i, part] of parts.entries()) {
        for (const row of rows) {
          const time = Date.parse(row.date)
          if (
            !used.has(row.id) &&
            Number.isFinite(time) &&
            time >= since - 5000 &&
            time <= latest &&
            (parts.length > 1 || !status || status === row.id) &&
            (ctx.d.format !== 'photo' || row.photos === ctx.d.assets.length) &&
            (ctx.d.format !== 'video' || row.video) &&
            (await matchesXText(row, part, resolve))
          ) {
            used.add(row.id)
            hits.set(i, row)
            break
          }
        }
      }
      if (hits.size === parts.length) break
      await proof.waitForTimeout(850)
    }
  } finally {
    await proof.close().catch(() => {})
  }
  const ordered = parts.map((_, i) => hits.get(i)).filter((row) => !!row)
  if (status && !ordered.some((row) => row.id === status))
    return { state: 'unknown', message: 'X 提示的链接与回读内容不一致，请先检查原帖。' }
  if (new Set(ordered.map((row) => row.id)).size !== ordered.length)
    return { state: 'unknown', message: 'X 返回了重复的帖子编号，请核对原帖。' }
  for (const item of ordered) ctx.record(item.id, item.url)
  if (ordered.length !== parts.length)
    return {
      state: ordered.length ? 'partial' : 'unknown',
      message:
        '已核实 ' + ordered.length + ' / ' + parts.length + ' 条 X 原帖，请先检查主页，避免重复提交。',
    }
  return {
    state: 'accepted',
    message: '已在 X 回读本人发布的 ' + parts.length + ' 条帖子，正文和附件数量已核对。',
  }
}

export async function postXWeb(page: Page, ctx: Context): Promise<Outcome> {
  const { dialog, submit } = await prepareX(page, ctx)
  const toast = page.locator(
    '[data-testid="toast"] a[href*="/status/"],[role="alert"] a[href*="/status/"]',
  )
  const existing = new Set(
    await toast.evaluateAll((links) => links.map((a) => (a as HTMLAnchorElement).href)),
  )
  const since = Date.now()
  ctx.begin()
  if (!ctx.confirmXWebPost) ctx.present?.(page)
  if (ctx.confirmXWebPost) await submit.click({ timeout: 10000 })
  const until = Date.now() + (ctx.confirmXWebPost ? 90000 : 600000)
  let receipt: string | undefined
  let closedAt = 0
  while (!page.isClosed() && Date.now() < until) {
    if (new URL(page.url()).origin !== root.x) break
    const links = await toast.evaluateAll((links) => links.map((a) => (a as HTMLAnchorElement).href))
    receipt ??= links
      .filter((link) => !existing.has(link))
      .map((link) => xStatus(link, ctx.account.id))
      .find(Boolean)
    if (!(await dialog.isVisible())) {
      closedAt ||= Date.now()
      if (receipt || Date.now() - closedAt > 3500) break
    }
    await page.waitForTimeout(250)
  }
  if (page.isClosed() || !closedAt)
    return { state: 'manual', message: '未取得 X 的发帖回执，请核对官网主页后再操作。' }
  return verifyXReceipt(page, ctx, since, receipt)
}
