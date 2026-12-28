import type { Browser, BrowserContext, Page, Locator } from 'playwright-core'
import { type YouTubeLogin, waitForStudio } from './youtube-login.ts'
import { reviewYouTube } from './youtube-receipt.ts'
import { type XLogin, waitForX, readXAccount, postXWeb } from './x-web.ts'
import { launch } from '../browser.ts'
import { Problem } from '../workspace/errors.ts'
import type { Identity, BrowserSite } from './catalog.ts'
import { accepted, type Context, type Outcome } from './http.ts'
import { root, home, onSite, readStudioAccount, prepareStudio } from './web-sites.ts'

async function readAccount(p: BrowserSite, page: Page): Promise<Identity | undefined> {
  if (!onSite(p, page)) return
  if (p === 'x') return readXAccount(page)
  if (p === 'facebook') {
    const id = (await page.context().cookies(root.facebook)).find((x) => x.name === 'c_user')?.value
    if (
      id &&
      /^\d+$/.test(id) &&
      (await page.locator('[role="navigation"],[role="banner"]').first().isVisible())
    )
      return { id, label: 'Facebook · ' + id }
  } else if (p === 'substack') {
    const profiles = page
      .locator(
        'nav a[href^="/@"],header a[href^="/@"][aria-label="Profile"],[aria-label="Profile"][href*="/@"],a[href*="/@"]:text-is("Profile"),a[href*="/@"]:text-is("个人资料")',
      )
      .filter({ visible: true })
    const handles = new Set<string>()
    for (const href of await profiles.evaluateAll((els) => els.map((el) => el.getAttribute('href')))) {
      if (!href) continue
      const u = new URL(href, root.substack)
      const h = u.pathname.match(/^\/@([\w-]+)\/?$/)?.[1]
      if (u.origin === root.substack && h) handles.add(h)
    }
    if (handles.size !== 1) return
    const [handle] = handles
    if (handle) return { id: handle, label: '@' + handle }
  } else return readStudioAccount(p, page)
}
async function choose(loc: Locator) {
  const el = loc.filter({ visible: true }).first()
  await el.waitFor({ timeout: 12000 })
  await el.click({ timeout: 6000 })
}
export async function fillComposer(page: Page, p: 'facebook' | 'substack', ctx: Context) {
  const fb = p === 'facebook'
  if (!onSite(p, page)) throw new Problem('需要在官网重新登录')
  if (fb) {
    if (page.url().split('?')[0].split('/')[4] !== ctx.d.group)
      throw new Problem('打开的群组与目标不一致')
    await choose(
      page.getByText(
        /^(Write something|Create a public post|写点什么|说点什么|发布帖子|创建帖子)(…|\.{3})?$/i,
      ),
    )
  } else {
    const shortcut = page
      .getByText(
        /^(What's on your mind\?|Share a thought|Write a note|New note|写笔记|发布短文)(…|\.{3})?$/i,
      )
      .filter({ visible: true })
      .first()
    if (await shortcut.isVisible()) await shortcut.click()
    else {
      await choose(page.getByText(/^(Create|创建|创作)$/i))
      await choose(page.getByText(/^(Note|New note|笔记|短文)$/i))
    }
  }
  const field = fb
    ? '[contenteditable="true"][role="textbox"]'
    : '.ProseMirror[contenteditable="true"],[contenteditable="true"][role="textbox"]'
  const dialog = page
    .locator('[role="dialog"],dialog,[aria-modal="true"]')
    .filter({ has: page.locator(field) })
    .filter({ visible: true })
  const editor = dialog.locator(field).filter({ visible: true })
  await editor.first().waitFor({ timeout: 12000 })
  if ((await dialog.count()) !== 1 || (await editor.count()) !== 1 || (await editor.innerText()).trim())
    throw new Problem('编辑器不唯一或已有草稿，已停止')
  if (
    await dialog
      .locator(
        'video:visible,img[src^="blob:"]:visible,[aria-label*="Remove photo" i]:visible,[aria-label*="Remove video" i]:visible',
      )
      .count()
  )
    throw new Problem('官网已有附件，已停止以避免混入旧稿')
  if (ctx.d.text) {
    await editor.fill(ctx.d.text)
    if ((await editor.innerText()).trim().replace(/\s+/g, ' ') !== ctx.d.text.replace(/\s+/g, ' '))
      throw new Problem('正文回读不一致')
  }
  if (ctx.files.length) {
    const file = dialog.locator('input[type="file"]:not(:disabled)')
    const kind = ctx.d.assets[0].kind === 'photo' ? 'image' : 'video'
    const specific = dialog.locator('input[type=file]:not(:disabled)[accept*="' + kind + '"]')
    const paths = ctx.files.map((x) => x.path)
    const previews = dialog.locator(
      kind === 'video'
        ? 'video:visible, [data-testid="video-preview"]:visible'
        : 'img[src^="blob:"]:visible,img[src^="data:"]:visible,img[src*="substackcdn.com/image/fetch/"]:visible',
    )
    const removals = dialog.locator(
      '[aria-label*="Remove" i]:visible,[title*="Remove" i]:visible,[aria-label*="移除"]:visible',
    )
    const initialImages = await previews.count(),
      initialRemovals = await removals.count()
    if ((await specific.count()) === 1) await specific.setInputFiles(paths)
    else if ((await file.count()) === 1) await file.setInputFiles(paths)
    else {
      const event = page.waitForEvent('filechooser', { timeout: 10000 }).catch(() => undefined)
      await choose(
        dialog
          .locator('button,[role="button"]')
          .filter({ hasText: /^(Photo\/video|Photo|Image|Video|照片\/视频|添加图片|添加视频)$/i })
          .or(
            dialog.locator(
              '[aria-label*="Photo"],[aria-label*="Video"],[title*="image" i],[title*="video" i]',
            ),
          ),
      )
      const chooser = await event
      if (!chooser) throw new Problem('找不到附件选择框')
      await chooser.setFiles(paths)
    }
    await previews
      .nth(initialImages + paths.length - 1)
      .or(removals.nth(initialRemovals + paths.length - 1))
      .first()
      .waitFor({ state: 'visible', timeout: 120000 })
    await dialog
      .locator('[role="progressbar"],[aria-busy="true"]')
      .first()
      .waitFor({ state: 'hidden', timeout: 180000 })
  }
  if (!onSite(p, page)) throw new Problem('发布页已变化，停止提交')
  const submit = dialog
    .getByRole('button', { name: /^(Post|Post note|发布|发表|发布笔记)$/i, exact: true })
    .filter({ visible: true })
  await submit.first().waitFor()
  if ((await submit.count()) !== 1) throw new Problem('无法唯一识别发布按钮')
  return { submit, dialog }
}
// A missing/expired session must never be treated as an instruction to open a login window.
const interactiveLogin = Symbol('interactive login')
export class WebLogin {
  constructor(
    private openBrowser: typeof launch = launch,
    private studio?: YouTubeLogin,
    private xLogin?: XLogin,
  ) {}
  private active = new Set<Browser>()
  async close() {
    await Promise.all([this.studio?.close(), this.xLogin?.close()])
    await Promise.allSettled([...this.active].map((b) => b.close()))
  }
  private async run<T>(
    p: BrowserSite,
    session: string | typeof interactiveLogin,
    action: (ctx: BrowserContext, page: Page) => Promise<T>,
  ) {
    const login = session === interactiveLogin
    if (!login && !session) throw new Problem('登录资料已失效，请重新登录')
    const state = login ? undefined : session
    if (p === 'youtube' && state && this.studio?.recognizes(state)) return this.studio.use(state, action)
    if (p === 'x' && state && this.xLogin) return this.xLogin.use(state, action)
    const b = await this.openBrowser(!login)
    this.active.add(b)
    try {
      const ctx = await b.newContext({
        acceptDownloads: false,
        locale: 'en-US',
        viewport: state ? { width: 1440, height: 980 } : null,
        storageState: state ? JSON.parse(state) : undefined,
      })
      const page = await ctx.newPage()
      page.setDefaultTimeout(15000)
      await page.goto(home(p, !state), {
        waitUntil: 'domcontentloaded',
        timeout: 45000,
      })
      return await action(ctx, page)
    } catch (e) {
      if (e instanceof Problem) throw e
      throw new Problem('无法确认当前官网页面，请检查网络、账号和编辑器', 422)
    } finally {
      await b.close().catch(() => {})
      this.active.delete(b)
    }
  }
  async login(p: BrowserSite) {
    if (p === 'youtube' && this.studio) return this.studio.login()
    if (p === 'x' && this.xLogin) return this.xLogin.login()
    return this.run(p, interactiveLogin, async (ctx, page) => {
      const until = Date.now() + 300000
      while (Date.now() < until && ctx.pages().length) {
        for (const tab of ctx.pages()) {
          const account = await readAccount(p, tab).catch(() => undefined)
          if (!account) continue
          // Confirm that a fresh context can restore the same identity before
          // telling the user that login is complete.
          const state = await ctx.storageState({ indexedDB: true })
          return { account, state: await this.verify(p, JSON.stringify(state), account.id) }
        }
        await new Promise((resolve) => setTimeout(resolve, 950))
      }
      throw new Problem('未检测到本人身份。请在官网打开首页或个人资料菜单后重试')
    })
  }
  async verify(p: BrowserSite, state: string, id: string) {
    const profile = p === 'x' ? this.xLogin : p === 'youtube' ? this.studio : undefined
    if (profile?.recognizes(state)) {
      return profile.use(state, async (_, page) => {
        await this.match(p, page, id)
        return state
      })
    }
    return this.run(p, state, async (ctx, page) => {
      await this.match(p, page, id)
      return JSON.stringify(await ctx.storageState({ indexedDB: true }))
    })
  }
  private async match(p: BrowserSite, page: Page, id: string) {
    if (p === 'x') {
      await waitForX(page, id)
      return
    }
    if (p === 'youtube') {
      await waitForStudio(page, id)
      return
    }
    for (let i = 0; i < 20; i++) {
      if ((await readAccount(p, page))?.id === id) return
      await page.waitForTimeout(800)
    }
    throw new Problem('无法确认原账号，请重新登录')
  }
  async post(p: BrowserSite, ctx: Context): Promise<Outcome> {
    return this.run(p, ctx.auth.token, async (_, page) => {
      await this.match(p, page, ctx.account.id)
      if (p === 'x') return postXWeb(page, ctx)
      if (p !== 'substack' && !(p === 'facebook' && ctx.d.format === 'group')) {
        const editor = (await prepareStudio(page, p, ctx)) ?? page
        if (p === 'youtube' && ctx.present) return reviewYouTube(editor, ctx)
        ctx.begin()
        ctx.present?.(editor)
        await editor.waitForEvent('close', { timeout: 600000 }).catch(() => {})
        return {
          state: 'manual',
          message: '页内核对已结束，未自动确认发布结果。请核实官网记录后补录链接。',
        }
      }
      if (p === 'facebook')
        await page.goto(root.facebook + '/groups/' + ctx.d.group + '/', {
          waitUntil: 'domcontentloaded',
        })
      const { submit, dialog } = await fillComposer(page, p, ctx)
      if (p === 'facebook') {
        ctx.begin()
        ctx.present?.(page)
        await dialog.waitFor({ state: 'hidden', timeout: 300000 }).catch(() => {})
        return { state: 'manual', message: '请在群组确认发布或待审核状态，手动登记作品链接' }
      }
      const links = page.locator('a[href*="/@' + ctx.account.id + '/note/c-"]').filter({ visible: true })
      const paths = () =>
        links.evaluateAll((nodes) => nodes.map((x) => (x as HTMLAnchorElement).pathname))
      const existing = new Set(await paths())
      await this.match(p, page, ctx.account.id)
      ctx.begin()
      await submit.click({ timeout: 90000 })
      await dialog.waitFor({ state: 'hidden', timeout: 90000 }).catch(() => {})
      for (let i = 0; i < 12 && !page.isClosed(); i++) {
        if (!onSite(p, page)) break
        const urls = await links.evaluateAll((nodes) => nodes.map((x) => x.getAttribute('href')))
        for (const [i, href] of urls.entries()) {
          if (!href) continue
          const url = new URL(href, root[p])
          if (url.origin !== root[p] || existing.has(url.pathname)) continue
          const id = url.pathname.match(/\/note\/(c-\d+)\/?$/)?.[1]
          if (id && url.pathname.startsWith('/@' + ctx.account.id + '/note/')) {
            const item = links.nth(i).locator('xpath=ancestor::*[self::article or @role="article"][1]')
            if (
              ctx.d.text &&
              (await item.innerText({ timeout: 400 }).catch(() => ''))
                .replace(/\s+/g, ' ')
                .includes(ctx.d.text.replace(/\s+/g, ' ')) &&
              (await links.nth(i).getAttribute('href')) === href
            ) {
              ctx.record(id, url.origin + url.pathname)
              return accepted
            }
          }
        }
        await page.waitForTimeout(700)
      }
      return {
        state: 'unknown',
        message: '未取得能核实的 Notes 链接，请先到作者主页确认',
      }
    })
  }
}
