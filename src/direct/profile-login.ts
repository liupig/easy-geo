import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { chromium, type BrowserContext, type Page } from 'playwright-core'
import { Problem } from '../workspace/errors.ts'
import { home } from './web-sites.ts'
import type { Identity, Overview } from './catalog.ts'

import { installed, checkDisplay, type Product } from '../desktop.ts'
export { installed }
type Site = 'youtube' | 'x'
export function studioArgs(dir: string, site: Site = 'youtube') {
  return [
    '--user-data-dir=' + dir,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-mode',
    '--new-window',
    home(site, true),
  ]
}
// The login process belongs to the user. No automation, debugging port,
// password collection or access to the user's ordinary browser profile.
async function interactive(exe: string, dir: string, site: Site) {
  try {
    checkDisplay()
  } catch (e) {
    throw new Problem((e as Error).message)
  }
  await new Promise<void>((resolve, reject) => {
    const proc = spawn(exe, studioArgs(dir, site), { stdio: 'ignore', shell: false, windowsHide: false })
    proc.once('error', () => reject(new Problem('无法启动独立浏览器，请检查 Chrome 或 Edge')))
    proc.once('exit', (code) =>
      code === 0 ? resolve() : reject(new Problem('登录窗口异常退出，请重试')),
    )
  })
}
export async function openStudio(exe: string, dir: string, headless: true) {
  if (headless !== true) throw new Problem('专用浏览器仅允许后台运行，登录请使用登录入口')
  return chromium.launchPersistentContext(dir, {
    executablePath: exe,
    headless,
    chromiumSandbox: true,
    viewport: { width: 1440, height: 980 },
    acceptDownloads: false,
    timeout: 25000,
  })
}
export type StudioRuntime = {
  installed: typeof installed
  interactive: typeof interactive
  open: typeof openStudio
}
export class ProfileLogin {
  private readonly contexts = new Set<BrowserContext>()
  private stopped = false
  progress: Overview['youtubeLogin']
  private pending?: string
  private readonly pendingPath: string
  readonly label: string
  readonly checking: NonNullable<Overview['youtubeLogin']>
  private readonly marker: string
  constructor(
    private readonly dataDir: string,
    readonly site: Site,
    private readonly check: (page: Page, expected?: string) => Promise<Identity>,
    private readonly runtime: StudioRuntime = { installed, interactive, open: openStudio },
  ) {
    this.label = site === 'x' ? 'X' : 'YouTube'
    this.marker = site + '-profile:'
    this.checking = {
      phase: 'checking',
      message: '正在核对' + (site === 'x' ? ' X 账号' : ' YouTube Studio 频道') + '，请稍候。',
    }
    this.pendingPath = join(dataDir, '.' + site + '-pending')
    if (existsSync(this.pendingPath)) {
      this.pending = readFileSync(this.pendingPath, 'utf8')
      this.progress = {
        phase: 'error',
        message: '已保留上次的专用浏览器资料。若已关闭登录窗口，可直接重新核对。',
      }
    }
  }
  get status() {
    return (
      this.progress && { ...this.progress, canRetry: !!this.pending && this.progress.phase === 'error' }
    )
  }
  async complete(state: string) {
    if (this.pending === state) {
      await rm(this.pendingPath, { force: true })
      this.pending = undefined
    }
    this.progress = undefined
  }
  async discard() {
    if (!this.pending) throw new Problem('没有待核对的登录资料', 409)
    const state = this.pending
    // A missing or invalid marker must never cause an unrelated directory to be removed.
    const location = await this.location(state).catch(() => undefined)
    if (location) await this.release(state)
    await this.complete(state)
  }
  recognizes(state: string) {
    return state.startsWith(this.marker)
  }
  private async location(state: string) {
    const match =
      /^(chrome|msedge):([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/.exec(
        this.recognizes(state) ? state.slice(this.marker.length) : '',
      )
    if (!match) throw new Problem(this.label + ' 登录资料无效，请重新连接')
    const root = await realpath(this.dataDir)
    const dir = join(root, this.site + '-' + match[2])
    if (
      (await realpath(dir).catch(() => '')) !== dir ||
      dirname(dir) !== root ||
      (await readFile(join(dir, '.easy-geo-profile'), 'utf8').catch(() => '')) !== state
    )
      throw new Problem('找不到对应的 ' + this.label + ' 专用浏览器资料，请重新连接')
    return { dir, product: match[1] as Product }
  }
  async release(state: string) {
    if (!this.recognizes(state)) return
    const { dir } = await this.location(state)
    await rm(dir, { recursive: true, maxRetries: 5, retryDelay: 220 }).catch(() => {
      throw new Problem('请先关闭 ' + this.label + ' 专用浏览器窗口，再断开账号')
    })
  }
  async close() {
    this.stopped = true
    await Promise.allSettled([...this.contexts].map((c) => c.close()))
  }
  async use<T>(state: string, action: (ctx: BrowserContext, page: Page) => Promise<T>) {
    const { dir, product } = await this.location(state)
    const exe = this.runtime.installed(product)
    if (!exe) throw new Problem('无法找到登录时使用的浏览器，请检查安装状态')
    if (this.stopped) throw new Problem('本机服务已关闭')
    // Only interactive() may launch a desktop window. Never retry in visible mode.
    const ctx = await this.runtime.open(exe, dir, true).catch(() => {
      throw new Problem('无法核对账号，请完全关闭 ' + this.label + ' 专用窗口后重试')
    })
    this.contexts.add(ctx)
    try {
      const page = ctx.pages()[0] ?? (await ctx.newPage())
      page.setDefaultTimeout(15000)
      const response = await page.goto(home(this.site), {
        waitUntil: 'domcontentloaded',
        timeout: 45000,
      })
      if (response && response.status() >= 400)
        throw new Problem(
          '访问 ' + this.label + ' 失败（HTTP ' + response.status() + '），请检查网络或稍后重试。',
          422,
        )
      return await action(ctx, page)
    } catch (e) {
      if (e instanceof Problem) throw e
      throw new Problem('无法访问 ' + this.label + '，请检查网络和账号登录状态', 422)
    } finally {
      await ctx.close().catch(() => {})
      this.contexts.delete(ctx)
    }
  }
  private async createProfile() {
    const product = this.runtime.installed('chrome') ? 'chrome' : 'msedge'
    if (!this.runtime.installed(product))
      throw new Problem('请安装桌面版 Chrome 或 Edge，再登录 ' + this.label)
    const id = randomUUID(),
      state = this.marker + product + ':' + id
    const dir = join(await realpath(this.dataDir), this.site + '-' + id)
    await mkdir(dir, { mode: 0o700 })
    try {
      await writeFile(join(dir, '.easy-geo-profile'), state, { flag: 'wx', mode: 0o600 })
      await writeFile(this.pendingPath, state, { flag: 'wx', mode: 0o600 })
    } catch (e) {
      await rm(dir, { recursive: true, force: true }).catch(() => {})
      throw e
    }
    this.pending = state
    return state
  }
  async reconnect(state: string, expected: string, checkOnly = false) {
    return this.checkProfile(state, checkOnly, expected)
  }
  async login(checkOnly = false) {
    if (checkOnly && !this.pending) throw new Problem('没有可核对的登录资料，请先登录。', 409)
    return this.checkProfile(this.pending ?? (await this.createProfile()), checkOnly)
  }
  private async checkProfile(state: string, checkOnly: boolean, expected?: string) {
    if (!checkOnly) {
      const { dir, product } = await this.location(state)
      const exe = this.runtime.installed(product)
      if (!exe) throw new Problem('无法找到登录时使用的浏览器，请检查安装状态')
      this.progress = {
        phase: 'waiting',
        message:
          '请在单独打开的 ' +
          (product === 'chrome' ? 'Chrome' : 'Edge') +
          ' 中登录。进入' +
          (this.site === 'x' ? ' X 首页' : ' YouTube Studio 频道首页') +
          '后，关闭这个专用窗口。随后将在后台核对账号。',
      }
      await this.runtime.interactive(exe, dir, this.site)
    }
    if (this.stopped) throw new Problem('本机服务已关闭')
    this.progress = this.checking
    const account = await this.use(state, (_, page) => this.check(page, expected))
    return { state, account }
  }
}
