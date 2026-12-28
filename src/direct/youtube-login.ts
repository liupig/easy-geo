import type { Page } from 'playwright-core'
import { Problem } from '../workspace/errors.ts'
import { readStudioAccount, root, studioSignedOut, StudioSignInRequired } from './web-sites.ts'
import { ProfileLogin, type StudioRuntime } from './profile-login.ts'
export { installed, openStudio, studioArgs } from './profile-login.ts'

// Use only the current page's origin and path category for diagnostics.
// URLs can include login hints, channel ids and redirect tokens.
export function studioIssue(url: string) {
  const { origin, pathname } = new URL(url)
  if (origin === 'https://accounts.google.com') {
    if (/\/(?:challenge|verify|signin\/rejected)(?:\/|$)/i.test(pathname))
      return 'Google 要求进一步验证。请在专用窗口中完成验证，再进入 Studio。'
    if (/accountchooser|chooseaccount/i.test(pathname))
      return 'Google 正在等待选择账号。请选择用于 YouTube 的账号，再进入 Studio。'
    return '重新打开 Studio 时回到了 Google 登录页。请点「继续登录」，确认进入频道首页后再关窗。'
  }
  if (origin === 'https://consent.youtube.com' || origin === 'https://consent.google.com')
    return '请在专用窗口中完成 Google 的隐私选项，再进入 Studio。'
  if (origin === 'https://www.youtube.com' || origin === 'https://youtube.com')
    return '当前停留在 YouTube。请在专用窗口选择或创建频道，再进入 YouTube Studio。'
  if (origin === root.youtube)
    return '已到达 Studio，但无法确认唯一的频道。请确认当前账号有频道管理权限，再重新核对。'
  return '没有到达 YouTube Studio，请检查网络后重新核对。'
}

export async function waitForStudio(page: Page, expected?: string) {
  const until = Date.now() + 35000
  let googleSince = 0
  let continued = false
  let stable: { id: string; since: number } | undefined
  while (Date.now() < until && !page.isClosed()) {
    if (await studioSignedOut(page)) throw new StudioSignInRequired()
    const account = await readStudioAccount('youtube', page).catch(() => undefined)
    if (account) {
      if (expected && expected !== account.id)
        throw new StudioSignInRequired('当前 Studio 频道与已连接频道不同，已停止操作。')
      if (stable?.id !== account.id) stable = { id: account.id, since: Date.now() }
      // The signed-out overlay may arrive after the initial channel shell.
      if (Date.now() - stable.since >= 1800 && !(await studioSignedOut(page))) return account
    } else stable = undefined
    const url = new URL(page.url())
    if (
      url.origin === root.youtube &&
      (await page
        .getByText(
          /使用的是不受支持的浏览器|不支援的瀏覽器|unsupported (?:or outdated )?browser|browser (?:isn.t|is not) supported|browser is (?:out of date|outdated)/i,
        )
        .filter({ visible: true })
        .first()
        .isVisible()
        .catch(() => false))
    ) {
      // Studio presents a browser recommendation before the channel shell on
      // desktop Headless. Only follow Studio's own optional same-origin link.
      const proceed = page
        .getByRole('link', {
          name: /^(?:跳至|跳转到|前往|略過並前往|跳到|Skip to|Continue to|Go to)\s*YouTube\s*(?:Studio|工作室|工作坊)$/i,
        })
        .filter({ visible: true })
      if (!continued && (await proceed.count()) === 1) {
        const href = await proceed.getAttribute('href')
        const target = href && new URL(href, url)
        if (
          target &&
          target.origin === root.youtube &&
          target.pathname === '/' &&
          !target.username &&
          !target.password
        ) {
          continued = true
          await proceed.click({ timeout: 5000 })
          await page.waitForTimeout(500)
          continue
        }
      }
      throw new Problem(
        'YouTube Studio 未能在后台打开。请更新登录时使用的 Chrome 或 Edge 后重新核对频道。',
        422,
      )
    }
    if (url.origin === 'https://accounts.google.com') {
      googleSince ||= Date.now()
      if (Date.now() - googleSince >= 10000) break
    } else googleSince = 0
    await page.waitForTimeout(500)
  }
  const last = page.url()
  if (new URL(last).origin === 'https://accounts.google.com')
    throw new StudioSignInRequired(studioIssue(last))
  throw new Problem(studioIssue(last), 422)
}

export class YouTubeLogin extends ProfileLogin {
  constructor(dataDir: string, runtime?: StudioRuntime) {
    super(dataDir, 'youtube', waitForStudio, runtime)
  }
}
