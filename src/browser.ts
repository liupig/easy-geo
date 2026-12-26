import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core'
import type { Draft, Platform } from './shared.ts'
import { adapters } from './platforms/index.ts'
import {
  Expired,
  StepError,
  challenge,
  ensureEditor,
  exact,
  loginURL,
  ready,
  receipt,
  sleep,
  successVisible,
  waitEnabled,
} from './platforms/tools.ts'
import { seal } from './session.ts'
import { observeVideo } from './platforms/videoChecks.ts'

export interface Driver {
  login(id: Platform): Promise<string>
  verify(id: Platform, session: string): Promise<string>
  publish(
    id: Platform,
    session: string,
    d: Draft,
    files: string[],
    committing: () => void,
    notice?: (message: string) => void,
  ): Promise<string | undefined>
  close(): Promise<void>
}
export async function launch(headless = true) {
  for (const channel of ['chrome', 'msedge']) {
    try {
      return await chromium.launch({ headless, channel, timeout: 15000 })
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
const snapshot = async (ctx: BrowserContext) =>
  seal(JSON.stringify(await ctx.storageState({ indexedDB: true })))
export class BrowserDriver implements Driver {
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
  async login(id: Platform) {
    const a = adapters[id]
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
              await action.click({ timeout: 3000 })
              clicked = true
            }
          }
          const gated =
            loginURL(p.url()) ||
            (await exact(p, /^(验证码登录|短信登录|扫码登录|立即登录|登录\/注册)$/).isVisible())
          if (gated) wasLogin = true
          if (!gated && !(await challenge(p).isVisible())) {
            const seen = await ready(p, a, a.url)
            // Login may land on the creator dashboard. Verify the saved state using the background publishing browser.
            if ((seen || wasLogin) && Date.now() > nextProbe) {
              nextProbe = Date.now() + 15000
              return await this.verify(id, await snapshot(ctx))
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
  async verify(id: Platform, session: string) {
    const a = adapters[id]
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
      return snapshot(ctx)
    })
  }
  async publish(
    id: Platform,
    session: string,
    d: Draft,
    files: string[],
    committing: () => void,
    notice?: (message: string) => void,
  ) {
    const a = adapters[id],
      url = a.otherUrl?.(d.kind) ?? a.url
    const state = await seal(session, true).catch(() => {
      throw new Expired('无法还原登录状态，请重新登录')
    })
    return this.run(id !== 'douyin', async (b) => {
      const ctx = await b.newContext({
        locale: 'zh-CN',
        storageState: JSON.parse(state),
        acceptDownloads: false,
        viewport: { width: 1440, height: 960 },
      })
      const p = await open(ctx, url)
      await publishPage(p, id, d, files, committing, notice)
      return snapshot(ctx).catch(() => undefined)
    })
  }
}

export async function publishPage(
  p: Page,
  id: Platform,
  d: Draft,
  files: string[],
  committing: () => void,
  notice?: (message: string) => void,
) {
  const a = adapters[id],
    url = a.otherUrl?.(d.kind) ?? a.url
  await ensureEditor(p, a, url)
  let started = false
  // A site may change from a two-stage dialog to a direct publish action.
  function begin() {
    if (!started) {
      committing()
      started = true
    }
  }
  if (await successVisible(p, url)) throw new StepError('当前页面已有成功提示，已停止')
  const submit = await a.prepare(p, d, files, begin)
  await waitEnabled(submit)
  if (
    new URL(p.url()).origin !== new URL(url).origin ||
    loginURL(p.url()) ||
    (await challenge(p).isVisible())
  )
    throw new Expired('需要重新登录或验证')
  if (await successVisible(p, url)) throw new StepError('当前页面已有成功提示，无法区分本次回执，已停止')
  const clickSubmit = (trial: boolean) =>
    a.clickSubmit ? a.clickSubmit(p, submit, trial) : submit.click({ trial, timeout: 10000 })
  await clickSubmit(true)
  const before = p.url()
  begin()
  if (d.kind === 'video' && (id === 'bilibili' || id === 'douyin')) {
    return observeVideo(
      p,
      id,
      () => clickSubmit(false),
      async () => {
        await Promise.all([receipt(p, a, before, 100000, notice), a.afterClick?.(p)])
      },
    )
  }
  await clickSubmit(false)
  await Promise.all([receipt(p, a, before), a.afterClick?.(p)])
}
