import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core'
import { modeFor, type Draft, type Platform } from './shared.ts'
import { browserAdapter } from './platforms/index.ts'
import {
  Expired,
  type PublishNotice,
  StepError,
  challenge,
  ensureEditor,
  exact,
  gated,
  ready,
  receipt,
  sleep,
  successVisible,
  waitEnabled,
} from './platforms/tools.ts'
import { installed, checkDisplay } from './desktop.ts'
import { seal } from './session.ts'
import { readIdentity } from './workspace/health.ts'
import { articleLink, checkLink } from './workspace/work-link.ts'
import { articlePreview, inlineIds } from './workspace/format.ts'
import type { WorkLink } from './workspace/contracts.ts'
import { checkJuejinPublishing, juejinArticles } from './platforms/juejin.ts'
import { confirmBiliDynamic, visibleBiliDynamic } from './platforms/bilibili.ts'
import { observePublish } from './platforms/videoChecks.ts'
import { articleBaseline } from './platforms/articleEvidence.ts'
import { channelsBaseline } from './platforms/channelsEvidence.ts'

export interface Driver {
  verificationImage?(): Promise<Buffer | undefined>
  inspect?(p: Platform, workId: string, expected?: Draft, url?: string): Promise<WorkLink | undefined>
  trial?(p: Platform, session: string, d: Draft, files: string[]): Promise<void>
  login(id: Platform, identity?: (id: string) => void): Promise<string>
  verify(id: Platform, session: string, identity?: (id: string) => void): Promise<string>
  publish(
    id: Platform,
    session: string,
    d: Draft,
    files: string[],
    committing: () => void,
    notice?: PublishNotice,
    proof?: (link: WorkLink) => void,
  ): Promise<string | undefined>
  close(): Promise<void>
}
export async function launch(headless = true) {
  if (!headless)
    try {
      checkDisplay()
    } catch (e) {
      throw new StepError((e as Error).message)
    }
  for (const channel of ['chrome', 'msedge'] as const) {
    try {
      const executablePath = installed(channel)
      return await chromium.launch({
        headless,
        ...(executablePath ? { executablePath } : { channel }),
        timeout: 15000,
      })
    } catch {}
  }
  throw new StepError('无法启动浏览器，请安装 Chrome 或 Edge')
}
async function open(ctx: BrowserContext, url: string) {
  const p = await ctx.newPage()
  p.setDefaultTimeout(12000)
  try {
    await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 })
  } catch {
    if (p.url() === 'about:blank' || p.url().startsWith('chrome-error:'))
      throw new StepError('无法访问平台，请检查网络')
  }
  return p
}
type WebState = Awaited<ReturnType<BrowserContext['storageState']>>
// CSDN restores the last Markdown document from editor-local storage, even on
// /md/. Give each new submission a blank editor without touching the saved
// document. Keep the normal signed-in cookies and all other origins intact.
export function submissionState(id: Platform, state: WebState, original?: WebState): WebState {
  if (id !== 'csdn') return state
  const editor = new URL(browserAdapter('csdn').url).origin
  return {
    ...state,
    origins: [
      ...state.origins.filter((entry) => entry.origin !== editor),
      ...(original?.origins.filter((entry) => entry.origin === editor) ?? []),
    ],
  }
}
const snapshot = async (ctx: BrowserContext, saved?: { id: Platform; original: WebState }) => {
  const state = await ctx.storageState({ indexedDB: true })
  return seal(JSON.stringify(saved ? submissionState(saved.id, state, saved.original) : state))
}
export async function articleReceipt(page: Page, id: Platform, d: Draft) {
  const link = articleLink(id, page.url())
  if (!link || !d.title.trim() || d.kind !== 'article') return
  const clean = (s: string) => s.normalize('NFKC').replace(/[\s*_#~\x60>]+/g, '')
  const display = articlePreview(d.body, id)
  const expected = clean(display.images.length ? display.parts.join(' ') : display.text).slice(0, 32)
  if (expected.length < 8) return
  const info = await page.evaluate(() => {
    const root = document.querySelector(
      'article,.article-content,#content_views,#cnblogs_post_body,.RichText,.article-detail',
    )
    return {
      title: document.querySelector('h1')?.textContent || '',
      body: (root as HTMLElement | null)?.innerText || '',
      canonical:
        document.querySelector('link[rel="canonical"]')?.getAttribute('href') ||
        document.querySelector('meta[property="og:url"]')?.getAttribute('content'),
    }
  })
  if (
    !info.canonical ||
    articleLink(id, new URL(info.canonical, page.url()).href)?.url !== link.url ||
    clean(info.title) !== clean(d.title) ||
    !clean(info.body).includes(expected)
  )
    return
  return link
}
export class BrowserDriver implements Driver {
  private verifying?: Page
  async verificationImage() {
    const page = this.verifying
    if (!page || page.isClosed() || new URL(page.url()).origin !== 'https://creator.douyin.com') return
    const shot = await page.screenshot({ type: 'png', timeout: 3500 }).catch(() => undefined)
    if (
      page === this.verifying &&
      !page.isClosed() &&
      new URL(page.url()).origin === 'https://creator.douyin.com'
    )
      return shot
  }
  browsers = new Set<Browser>()
  async close() {
    await Promise.allSettled([...this.browsers].map((b) => b.close()))
  }
  private async run<T>(headless: boolean, work: (b: Browser) => Promise<T>) {
    const b = await launch(headless)
    this.browsers.add(b)
    try {
      return await work(b)
    } finally {
      await b.close().catch(() => {})
      this.browsers.delete(b)
    }
  }
  async inspect(id: Platform, workId: string, expected?: Draft, url?: string) {
    const link = checkLink(id, workId, url)
    if (!link?.url) return
    return this.run(true, async (b) => {
      const ctx = await b.newContext({ acceptDownloads: false })
      const page = await open(ctx, link.url!)
      if (id === 'bilibili' && link.url!.startsWith('https://t.bilibili.com/')) {
        if (expected && (await visibleBiliDynamic(page, link.url!, expected))) return link
        return
      }
      if (articleLink(id, link.url!)) {
        if (!expected) return
        const found = await articleReceipt(page, id, expected).catch(() => undefined)
        return found?.url === link.url ? found : undefined
      }
      const canonical = await page
        .locator('link[rel="canonical"],meta[property="og:url"]')
        .first()
        .evaluate((n) => n.getAttribute('href') || n.getAttribute('content'))
        .catch(() => null)
      if (
        !canonical ||
        new URL(page.url()).origin !== new URL(link.url!).origin ||
        new URL(page.url()).pathname.replace(/\/$/, '') !== new URL(link.url!).pathname ||
        /已删除|内容不存在|视频不存在|审核中|仅自己可见|访问受限/.test(await page.title()) ||
        new URL(canonical, link.url).origin !== new URL(link.url!).origin ||
        new URL(canonical, link.url).pathname.replace(/\/$/, '') !== new URL(link.url!).pathname
      )
        return
      if (
        (await page.locator('video,meta[property="og:video"]').count()) &&
        (await page.locator('h1,meta[property="og:title"]').count())
      )
        return link
    })
  }
  async trial(id: Platform, session: string, d: Draft, files: string[]) {
    const a = browserAdapter(id),
      url = a.otherUrl?.(d.kind) ?? a.url
    const storageState = submissionState(id, JSON.parse(await seal(session, true)))
    await this.run(true, async (b) => {
      const ctx = await b.newContext({ storageState, locale: 'zh-CN', acceptDownloads: false })
      const page = await open(ctx, url)
      await ensureEditor(page, a, url)
      await a.prepare(page, d, files, () => {
        throw new StepError('该操作可能触发提交，试填已停止')
      })
      // prepare() has completed and checked the editor. Never click the trial submit button.
    })
  }
  async login(id: Platform, identity?: (id: string) => void) {
    const a = browserAdapter(id)
    return this.run(false, async (b) => {
      const ctx = await b.newContext({ locale: 'zh-CN', viewport: null, acceptDownloads: false })
      const p = await open(ctx, a.url)
      const until = Date.now() + 300000
      let clicked = false,
        wasLogin = false,
        nextProbe = 0
      while (Date.now() < until && b.isConnected() && !p.isClosed()) {
        try {
          if (a.loginButton && !clicked) {
            const action = exact(p, a.loginButton)
            if (await action.isVisible()) {
              wasLogin = true
              await action.click({ timeout: 3000 })
              clicked = true
            }
          }
          const locked = await gated(p, a)
          if (locked) wasLogin = true
          if (!locked && !(await challenge(p).isVisible())) {
            const seen = await ready(p, a, a.url)
            // Login may land on the creator dashboard. Verify the saved state using the background publishing browser.
            if ((seen || wasLogin) && Date.now() > nextProbe) {
              nextProbe = Date.now() + 15000
              return await this.verify(id, await snapshot(ctx), identity)
            }
          }
        } catch (e) {
          if (e instanceof Expired) wasLogin = true
          else if (e instanceof StepError) throw e
        }
        await sleep(1100)
      }
      throw new StepError(p.isClosed() ? '已关闭登录窗口' : '登录超时，未能确认创作权限')
    })
  }
  async verify(id: Platform, session: string, identity?: (id: string) => void) {
    const a = browserAdapter(id)
    const state = await seal(session, true).catch(() => {
      throw new Expired('无法还原登录状态，请重新登录')
    })
    return this.run(true, async (b) => {
      const ctx = await b.newContext({
        locale: 'zh-CN',
        storageState: JSON.parse(state),
        acceptDownloads: false,
      })
      const p = await open(ctx, a.url)
      await ensureEditor(p, a, a.url)
      const observed = await readIdentity(p, id)
      if (observed) identity?.(observed)
      return snapshot(ctx)
    })
  }
  async publish(
    id: Platform,
    session: string,
    d: Draft,
    files: string[],
    committing: () => void,
    notice?: PublishNotice,
    proof?: (link: WorkLink) => void,
  ) {
    const a = browserAdapter(id),
      url = a.otherUrl?.(d.kind) ?? a.url
    const state = await seal(session, true).catch(() => {
      throw new Expired('无法还原登录状态，请重新登录')
    })
    return this.run(true, async (b) => {
      const original: WebState = JSON.parse(state)
      const ctx = await b.newContext({
        locale: 'zh-CN',
        storageState: submissionState(id, original),
        acceptDownloads: false,
        viewport: { width: 1440, height: 960 },
      })
      if (id === 'juejin' && d.kind === 'article') {
        const list = await open(ctx, juejinArticles)
        try {
          await checkJuejinPublishing(list)
        } finally {
          await list.close().catch(() => {})
        }
      }
      const p = await open(ctx, url)
      try {
        await publishPage(
          p,
          id,
          d,
          files,
          committing,
          (message, state) => {
            if (id === 'douyin') this.verifying = state === 'verifying' ? p : undefined
            notice?.(message, state)
          },
          proof,
        )
      } finally {
        if (this.verifying === p) this.verifying = undefined
      }
      return snapshot(ctx, { id, original }).catch(() => undefined)
    })
  }
}

export async function publishPage(
  p: Page,
  id: Platform,
  d: Draft,
  files: string[],
  committing: () => void,
  notice?: PublishNotice,
  proof?: (link: WorkLink) => void,
) {
  const a = browserAdapter(id),
    url = a.otherUrl?.(d.kind) ?? a.url
  const draftOnly = modeFor(id, d.kind) === 'draft'
  const signal = draftOnly ? a.draftSuccess : undefined
  if (draftOnly && !signal) throw new StepError('缺少平台草稿回执配置')
  await ensureEditor(p, a, url)
  let started = 0
  // A site may change from a two-stage dialog to a direct publish action.
  function begin() {
    if (!started) {
      committing()
      started = Date.now()
    }
  }
  if (await successVisible(p, url, signal)) throw new StepError('当前页面已有成功提示，已停止')
  const display = d.kind === 'article' ? articlePreview(d.body, id) : undefined
  if (
    display &&
    (display.images.some((image) => !/^media:[a-f0-9-]{36}$/.test(image.src)) ||
      new Set([...inlineIds(d.body), ...(d.cover ? [d.cover] : [])]).size !== files.length)
  )
    throw new StepError('请先导入并核对所有正文插图，已停止提交')
  const managed = !draftOnly && d.kind === 'article' && (id === 'zhihu' || id === 'toutiao')
  const lookup = managed
    ? await articleBaseline(p, id, d.title)
    : id === 'channels' && d.kind === 'video'
      ? await channelsBaseline(p, d)
      : undefined
  const editorUrl = p.url()
  if (!managed && !lookup) return perform()

  // The first click may already publish. Check the dashboard for a new matching
  // work on a missing receipt, without clicking again.
  let issue: unknown
  try {
    await perform()
  } catch (e) {
    if (!started) throw e
    issue = e
  }
  const direct =
    managed && p.url() !== editorUrl && (await articleReceipt(p, id, d).catch(() => undefined))
  const match = direct || (await lookup?.(started, !!issue))
  if (match === 'pending') return
  if (match) proof?.(match)
  else if (issue) throw issue

  async function perform() {
    const submit = await a.prepare(
      p,
      display?.kind === 'text' ? { ...d, body: display.text } : d,
      files,
      begin,
    )
    if (id === 'zhihu' && started) {
      const until = Date.now() + 9000
      while (!(await submit.isVisible())) {
        if (await successVisible(p, url, signal)) return
        if (articleLink(id, p.url()) || p.isClosed() || Date.now() >= until)
          throw new StepError('知乎首次点击后未出现确认面板，请核实文章管理')
        await sleep(250)
      }
    }
    await waitEnabled(submit)
    if (
      new URL(p.url()).origin !== new URL(url).origin ||
      (await gated(p, a)) ||
      (await challenge(p).isVisible())
    )
      throw new Expired('需要重新登录或验证')
    if (await successVisible(p, url, signal)) {
      if (id === 'zhihu' && started) return
      throw new StepError('当前页面已有成功提示，无法区分本次回执，已停止')
    }
    const clickSubmit = (trial: boolean) =>
      a.clickSubmit ? a.clickSubmit(p, submit, trial) : submit.click({ trial, timeout: 10000 })
    await clickSubmit(true)
    const before = p.url()
    begin()
    if (id === 'bilibili' || (id === 'douyin' && d.kind === 'video')) {
      const dynamic = id === 'bilibili' && d.kind !== 'video'
      return observePublish(
        p,
        dynamic ? 'bilibiliDynamic' : id,
        () => clickSubmit(false),
        async (watch) => {
          await Promise.all([
            receipt(p, a, before, dynamic ? 40000 : 100000, signal, notice, watch),
            dynamic ? confirmBiliDynamic(p, d.biliDynamicRules, watch) : a.afterClick?.(p),
          ])
        },
        proof,
      )
    }
    await clickSubmit(false)
    if (managed || lookup) {
      // Channels can take over 30 seconds to create the work after the click.
      await receipt(p, a, before, managed ? 12000 : 40000, signal)
      return
    }
    try {
      await Promise.all([receipt(p, a, before, 40000, signal), a.afterClick?.(p)])
    } catch (e) {
      const match =
        !draftOnly && p.url() !== before && (await articleReceipt(p, id, d).catch(() => undefined))
      if (!match) throw e
      proof?.(match)
      return
    }
    if (!draftOnly && proof && p.url() !== before) {
      const match = await articleReceipt(p, id, d).catch(() => undefined)
      if (match) proof(match)
    }
  }
}
