import type { Page, Locator } from 'playwright-core'
import type { BrowserSite, Identity } from './catalog.ts'
import { segments } from './catalog.ts'
import type { Context } from './http.ts'
import { Problem } from '../workspace/errors.ts'

export const root = {
  youtube: 'https://studio.youtube.com',
  x: 'https://x.com',
  tiktok: 'https://www.tiktok.com',
  instagram: 'https://www.instagram.com',
  facebook: 'https://www.facebook.com',
  threads: 'https://www.threads.com',
  linkedin: 'https://www.linkedin.com',
  pinterest: 'https://www.pinterest.com',
  bluesky: 'https://bsky.app',
  googlebusiness: 'https://business.google.com',
  substack: 'https://substack.com',
} satisfies Record<BrowserSite, string>
export function home(p: BrowserSite, login = false) {
  const path: Partial<Record<BrowserSite, string>> = {
    x: login ? '/i/flow/login' : '/home',
    tiktok: login ? '/login' : '/',
    instagram: login ? '/accounts/login/' : '/',
    linkedin: login ? '/login' : '/feed/',
    substack: '/home',
    googlebusiness: '/locations',
    pinterest: login ? '/login/' : '/',
  }
  return root[p] + (path[p] ?? '/')
}
// Studio removes the details inputs on later steps. The upload dialog and
// its step controls survive that transition, unlike #title-textarea.
export const studioUploadDialog =
  'ytcp-uploads-dialog [role=dialog]:has(#step-badge-3):has(#next-button, #done-button), [role=dialog]:has(#title-textarea)'
export function onSite(p: BrowserSite, page: Page) {
  const u = new URL(page.url())
  const known =
    u.origin === root[p] ||
    (p === 'threads' && u.origin === 'https://threads.com') ||
    (p === 'googlebusiness' && u.origin === 'https://www.google.com' && u.pathname === '/search')
  return (
    known &&
    !/\/(sign-in|signin|login|checkpoint|challenge|two_factor|signup|authwall|consent|accounts\/login)(\/|$)/i.test(
      u.pathname,
    )
  )
}
type ProfileSite = Exclude<BrowserSite, 'x' | 'facebook' | 'substack' | 'youtube' | 'googlebusiness'>
// Limit profile matching to the signed-in navigation. Never take a feed author's identity.
const profiles: Record<ProfileSite, [string, RegExp]> = {
  tiktok: [
    'a[data-e2e="nav-profile"],a:has([data-e2e="nav-profile"]),a:has([data-e2e="profile-icon"]),nav a[href^="/@"]:has-text("Profile")',
    /^\/@([\w.-]+)\/?$/,
  ],
  instagram: [
    'nav a:has(img[alt*="profile picture" i]),a:has(img[alt*="profile picture" i]):has-text("Profile"),a:has(img[alt*="头像"]):has-text("个人主页"),a[aria-label="Profile"]',
    /^\/([\w.]+)\/?$/,
  ],
  threads: [
    'a:has(svg[aria-label="Profile"]),a:has(svg[aria-label="个人主页"]),nav a[href^="/@"][aria-label="Profile"]',
    /^\/@([\w.]+)\/?$/,
  ],
  linkedin: [
    '.profile-card-member-details a[href*="/in/"],.feed-identity-module a[href*="/in/"],.share-box-feed-entry__avatar,nav a[href*="/in/"][aria-label="Me"]',
    /^\/in\/([^/]+)\/?$/,
  ],
  pinterest: [
    '[data-test-id="header-profile"] a,a[data-test-id="header-profile"],a[aria-label="Your profile"],a:has([data-test-id="header-profile"])',
    /^\/([\w.-]+)\/?$/,
  ],
  bluesky: [
    'a[data-testid="profileBtn"],a[aria-label="Profile"],nav a[href*="/profile/"]:has-text("Profile"),a[data-testid="viewHeaderDrawerBtn"][href*="/profile/"]',
    /^\/profile\/([\w.:-]+)\/?$/,
  ],
}
// Studio can leave the signed-in shell and a channel URL underneath a blocking sign-out dialog.
export class StudioSignInRequired extends Problem {
  constructor(message = 'YouTube Studio 已退出登录，请在原专用窗口重新登录。') {
    super(message, 409)
  }
}
export async function studioSignedOut(page: Page) {
  return page.locator('[role="dialog"],[role="alertdialog"],ytcp-logged-out-dialog,ytcp-sign-in-dialog')
    .filter({ visible: true, hasText: /已退出登[录錄]|已登出|请登录你的频道|請登入你的頻道|signed out|sign in to (?:your channel|continue using)/i })
    .first().isVisible()
}
export async function readStudioAccount(
  p: Exclude<BrowserSite, 'x' | 'facebook' | 'substack'>,
  page: Page,
): Promise<Identity | undefined> {
  if (!onSite(p, page)) return
  if (p === 'youtube') {
    if (await studioSignedOut(page)) return
    const current = new URL(page.url())
    const channelId = (u: URL) =>
      u.origin === root.youtube ? u.pathname.match(/^\/channel\/(UC[\w-]{22})(?:\/|$)/)?.[1] : undefined
    // First paint can contain an invisible copy of the header. Only accept
    // the Studio shell and its own channel navigation, never links in content.
    const header = page
      .locator(
        'ytcp-header #create-icon,ytcp-header #create-button,#avatar-btn,ytcp-header #avatar-container,ytcp-button#create-icon,ytcp-header #avatar,ytcp-header ytcp-account-button',
      )
      .or(page.locator('ytcp-header').getByRole('button', { name: /^(Create|创建|建立)$/i }))
      .filter({ visible: true })
    const links = await page
      .locator(
        'ytcp-navigation-drawer a[href*="/channel/"],ytcp-side-nav a[href*="/channel/"],#main-menu a[href*="/channel/"]',
      )
      .filter({ visible: true })
      .evaluateAll((els) => els.map((el) => (el as HTMLAnchorElement).href))
    const ids = new Set(links.map((href) => channelId(new URL(href))).filter(Boolean))
    const urlId = channelId(current)
    if (urlId) ids.add(urlId)
    if (ids.size !== 1) return
    const [id] = ids
    if (!id) return
    const label = await page
      .locator(
        'ytcp-navigation-drawer #entity-name,ytcp-navigation-drawer #channel-title,ytcp-navigation-drawer .channel-name,#channel-name,#channel-link',
      )
      .filter({ visible: true })
      .first()
      .textContent({ timeout: 250 })
      .catch(() => null)
    if (!(await header.first().isVisible()) && !(urlId && links.length && label?.trim())) return
    if (page.url() !== current.href) return
    return { id, label: label?.trim().slice(0, 120) || 'YouTube · ' + id }
  }
  if (p === 'googlebusiness') {
    const account = page
      .locator(
        'a[aria-label*="Google Account"],a[aria-label*="Google 帐号"],a[aria-label*="Google 账号"]',
      )
      .filter({ visible: true })
      .first()
    const label = await account.getAttribute('aria-label', { timeout: 300 }).catch(() => null)
    const id = label?.match(/\(([^()\s]+@[^()\s]+)\)/)?.[1]
    if (
      id &&
      (new URL(page.url()).origin === root.googlebusiness ||
        (await page
          .getByText(/Your business on Google|您在 Google 上的商家/)
          .first()
          .isVisible()))
    )
      return {
        id,
        label:
          label!
            .split('(')[0]
            .replace(/^.*?[:：]/, '')
            .trim() || 'Google 商家',
      }
    return
  }
  const [selector, pattern] = profiles[p]
  const links = await page
    .locator(selector)
    .filter({ visible: true })
    .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('href')))
  const candidates = new Set<string>()
  for (const href of links) {
    if (!href) continue
    const u = new URL(href, page.url())
    if (u.origin !== new URL(page.url()).origin) continue
    const id = u.pathname.match(pattern)?.[1]
    if (id && !/^(accounts|login|profile|home|explore|feed|me)$/i.test(id)) candidates.add(id)
  }
  if (candidates.size !== 1) return
  const [id] = candidates
  return { id, label: '@' + decodeURIComponent(id) }
}

async function unique(locator: Locator, label: string, timeout = 13000) {
  const visible = locator.filter({ visible: true })
  await visible
    .first()
    .waitFor({ timeout })
    .catch(() => {})
  if ((await visible.count()) !== 1) throw new Problem('无法唯一识别官网的' + label + '，请核实官网页面')
  return visible
}
async function enter(locator: Locator, text: string, replace = false) {
  const field = await unique(locator, '稿件输入框')
  const read = () =>
    field.evaluate((el) =>
      el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
        ? el.value
        : (el as HTMLElement).innerText,
    )
  if (!replace && (await read()).trim()) throw new Problem('已有官网草稿，已停止以避免覆盖')
  await field.fill(text)
  const normalize = (s: string) => s.trim().replace(/\s+/g, ' ')
  if (normalize(await read()) !== normalize(text)) throw new Problem('官网稿件内容回读不一致')
}
async function attach(box: Locator, ctx: Context) {
  if (!ctx.files.length) return
  const kind = ctx.d.assets[0]?.kind
  const accept = kind === 'video' ? 'video' : kind === 'document' ? 'pdf' : 'image'
  const specific = box.locator('input[type=file]:not(:disabled)[accept*="' + accept + '" i]')
  const any = box.locator('input[type=file]:not(:disabled)')
  await any.first().waitFor({ state: 'attached', timeout: 10000 })
  const input = (await specific.count()) === 1 ? specific : any
  if (
    (await input.count()) !== 1 ||
    (await input.evaluate((el) => (el as HTMLInputElement).files?.length))
  )
    throw new Problem('请检查官网附件选择框或已存在的附件')
  await input.setInputFiles(ctx.files.map((f) => f.path))
}
async function action(box: Locator, label: RegExp) {
  const match = box
    .getByRole('button', { name: label })
    .or(box.getByRole('menuitem', { name: label }))
    .or(box.getByRole('link', { name: label }))
  await (await unique(match, '操作按钮')).click()
}
// The Studio menu opens the channel's community composer on www.youtube.com.
// Never fill a viewer comment, an old tab, or a different channel.
function isChannelPostPage(page: Page, id: string) {
  const u = new URL(page.url())
  return (
    u.origin === 'https://www.youtube.com' &&
    u.pathname.replace(/\/$/, '') === '/channel/' + id + '/posts'
  )
}
async function fillYouTubePost(studio: Page, ctx: Context) {
  const known = new Set(studio.context().pages())
  const label = /^(发帖|创建帖子|发布帖子|建立貼文|新增貼文|Create (?:a )?post)$/i
  // The dashboard can also contain a separate "Create post" shortcut behind the menu.
  const menu = studio.getByRole('menuitem', { name: label }).filter({ visible: true })
  await menu.first().waitFor({ timeout: 1500 }).catch(() => {})
  if (await studioSignedOut(studio)) throw new StudioSignInRequired()
  await (await unique((await menu.count()) ? menu : studio.getByText(label), '发帖入口')).click()
  let page: Page | undefined
  for (let n = 0; n < 120; n++) {
    const targets = studio
      .context()
      .pages()
      .filter((tab) => (tab === studio || !known.has(tab)) && isChannelPostPage(tab, ctx.account.id))
    if (targets.length === 1) {
      page = targets[0]
      break
    }
    if (targets.length > 1) break
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  if (!page) throw new Problem('无法核对发帖页与已登录频道，请检查频道的发帖权限')
  return fillYouTubeEditor(page, ctx)
}
export async function fillYouTubeEditor(page: Page, ctx: Context) {
  if (!isChannelPostPage(page, ctx.account.id)) throw new Problem('无法确认发帖频道')
  const box = await unique(
    page.locator('ytd-backstage-post-dialog-renderer'),
    'YouTube 社区发帖框',
    30000,
  )
  const open = box.locator('#placeholder-area').filter({ visible: true })
  const input = box.locator('ytd-commentbox #contenteditable-root[contenteditable=true]')
  await open.or(input).filter({ visible: true }).first().waitFor({ timeout: 10000 })
  if (await open.isVisible()) await open.click()
  const edit = await unique(input, '社区帖子正文')
  if (
    !isChannelPostPage(page, ctx.account.id) ||
    (await edit.innerText()).trim() ||
    (await box
      .locator(
        'ytd-backstage-multi-image-thumbnail-renderer:visible, #attachment-preview img:visible, #image-select:visible',
      )
      .count())
  )
    throw new Problem('频道变化或已有帖子草稿，已停止填稿')
  if (ctx.d.text) await enter(edit, ctx.d.text)
  if (ctx.d.format === 'photo') {
    await (await unique(box.locator('#image-button button'), '图片按钮')).click()
    const drop = await unique(
      box.locator('ytd-backstage-multi-image-select-renderer #dropzone'),
      '图片选择区',
    )
    const chooser = drop.locator('input[type=file][multiple][accept*="image"]:not(:disabled)')
    if (
      !isChannelPostPage(page, ctx.account.id) ||
      (await chooser.count()) !== 1 ||
      !ctx.files.length ||
      ctx.files.length !== ctx.d.assets.length
    )
      throw new Problem('无法确认频道或配图，请检查投稿素材')
    await chooser.setInputFiles(
      ctx.files.map((x) => x.path),
      { timeout: 60000 },
    )
    const thumbnails = box.locator('ytd-backstage-multi-image-thumbnail-renderer:visible')
    const single = box.locator('ytd-backstage-image-preview-renderer:visible img:visible')
    for (let i = 0; i < 90; i++) {
      if (
        (await thumbnails.count()) === ctx.files.length ||
        (ctx.files.length === 1 && (await single.count()) === 1)
      )
        break
      if (i === 89) throw new Problem('未确认全部配图，已停止，请核实图片格式与数量')
      await page.waitForTimeout(500)
    }
  }
  if (!isChannelPostPage(page, ctx.account.id)) throw new Problem('发帖频道已变化，已停止操作')
  return page
}
const fieldSelector =
  '[role="textbox"][contenteditable="true"],.ProseMirror[contenteditable="true"],.ql-editor[contenteditable="true"],textarea:not([readonly])'
async function prepareInstagram(page: Page, ctx: Context) {
  const dialogs = page.locator('[role=dialog]').filter({ visible: true })
  const notifications = dialogs.filter({
    has: page.getByRole('heading', { name: /^(Turn on notifications|开启通知|打开通知)$/i }),
  })
  const reelsNotice = dialogs.filter({
    has: page.getByRole('heading', { name: /^Video posts are now shared as reels$/i }),
  })
  await page.addLocatorHandler(notifications, async (box) => {
    await box.getByRole('button', { name: /^(Not now|暂不|以后再说)$/i }).click()
  })
  await page.addLocatorHandler(reelsNotice, async (box) => {
    await box.getByRole('button', { name: /^OK$/i }).click()
  })
  try {
    const story = ctx.d.format === 'story'
    const create = /^(New post|Create|创建|新帖子)$/i
    const menu = page
      .getByRole('button', { name: create })
      .or(page.getByRole('link', { name: create }))
      .or(page.getByRole('menuitem', { name: create }))
    const post = page
      .locator('a:has(svg[aria-label="Post" i]),a:has(svg[aria-label="帖子"])')
      .filter({ visible: true })
    const entry = await unique(menu.or(post), 'Instagram 创建入口')
    const directPost = (await post.count()) === 1
    if (story && directPost)
      throw new Problem('当前 Instagram 网页没有快拍创建入口，请在手机端发布 Stories')
    await entry.click()
    const upload = dialogs.filter({ has: page.locator('input[type=file]') })
    if (!directPost) {
      // Some layouts open a picker, others go straight to the ordinary post dialog.
      const type = story ? /^(Story|快拍)$/i : /^(Post|帖子)$/i
      const option = page
        .locator('[role=menuitem], [role=menu] [role=button], [role=menu] a, [role=menu] button')
        .filter({ hasText: type, visible: true })
      await option.or(upload).first().waitFor({ timeout: 15000 })
      if (!(await upload.count())) await (await unique(option, 'Instagram 投稿类型')).click()
      else if (story) throw new Problem('未确认 Instagram 快拍入口，已停止上传')
    }
    if (!onSite('instagram', page)) throw new Problem('Instagram 创作页已变化，已停止上传')
    await attach(await unique(upload, 'Instagram 素材窗口'), ctx)
    if (story) return
    // The first video upload can show an informational dialog above the crop step.
    const next = dialogs.locator('button,[role=button]').filter({ hasText: /^(Next|下一步)$/i })
    for (let i = 0; i < 2; i++) await (await unique(next, 'Instagram 下一步', 60000)).click()
    const editor = await unique(
      dialogs.filter({ has: page.getByRole('button', { name: /^(Share|分享|共享)$/i }) }),
      'Instagram 分享窗口',
    )
    if (ctx.d.text) await enter(editor.locator(fieldSelector), ctx.d.text)
  } finally {
    await page.removeLocatorHandler(notifications)
    await page.removeLocatorHandler(reelsNotice)
  }
}
export async function prepareStudio(page: Page, p: Exclude<BrowserSite, 'x' | 'substack'>, ctx: Context) {
  if (!onSite(p, page)) throw new Problem('请先在官网重新登录')
  const { d } = ctx
  const body = page.locator('body')
  const navigate = async (path: string) => {
    await page.goto(root[p] + path, { waitUntil: 'domcontentloaded', timeout: 45000 })
    if (!onSite(p, page)) throw new Problem('官网要求重新登录或验证')
  }
  if (p === 'youtube') {
    if (await studioSignedOut(page)) throw new StudioSignInRequired()
    await (
      await unique(
        page
          .locator('ytcp-header #create-icon,ytcp-header #create-button,ytcp-button#create-icon')
          .or(page.getByRole('button', { name: /^(Create|创建|建立)$/i }))
          .filter({ visible: true })
          .first(),
        '创建按钮',
      )
    ).click()
    if (d.format === 'photo' || d.format === 'post') return fillYouTubePost(page, ctx)
    // Do not click the dashboard's upload shortcut behind the open Create menu.
    const menu = page
      .locator('[role="menuitem"],tp-yt-paper-item,#text-item-0')
      .filter({ hasText: /^\s*(Upload videos|上传视频|上傳影片)\s*$/i, visible: true })
    try {
      if (await studioSignedOut(page)) throw new StudioSignInRequired()
      await menu.first().waitFor({timeout: 2500}).catch(() => {})
      const upload = (await menu.count()) ? menu : page.getByText(/^(Upload videos|上传视频|上傳影片)$/i)
      await (await unique(upload, '上传视频')).click({timeout: 6000})
    } catch (e) {
      if (await studioSignedOut(page)) throw new StudioSignInRequired()
      throw e
    }
    const dialog = page
      .locator('ytcp-uploads-dialog,ytcp-uploads-file-picker,[role=dialog]')
      .filter({ has: page.locator('input[type=file]') })
      .first()
    if (await studioSignedOut(page)) throw new StudioSignInRequired()
    await attach(dialog, ctx)
    const editor = page
      .locator('ytcp-uploads-dialog,[role=dialog]')
      .filter({ has: page.locator('#title-textarea') })
      .first()
    await enter(editor.locator('#title-textarea [contenteditable=true]'), d.title!, true)
    if (d.text) await enter(editor.locator('#description-textarea [contenteditable=true]'), d.text)
    const audience = editor.locator(
      'tp-yt-paper-radio-button[name="' +
        (d.children ? 'VIDEO_MADE_FOR_KIDS_MFK' : 'VIDEO_MADE_FOR_KIDS_NOT_MFK') +
        '"]',
    )
    if (d.children !== undefined && (await audience.count()) === 1) await audience.click()
    return
  }
  if (p === 'tiktok') {
    await navigate('/tiktokstudio/upload')
    await attach(body, ctx)
    const caption = [d.title, d.text].filter(Boolean).join('\n')
    if (caption)
      await enter(
        body.locator(
          '[data-e2e="caption_container"] [contenteditable=true],.public-DraftEditor-content[contenteditable=true],.notranslate[contenteditable=true]',
        ),
        caption,
        true,
      )
    return
  }
  if (p === 'pinterest') {
    await navigate('/pin-creation-tool/')
    await attach(body, ctx)
    if (d.title)
      await enter(body.locator('input[id*="title" i],textarea[placeholder*="title" i]'), d.title)
    if (d.text)
      await enter(
        body.locator('[contenteditable=true][role=textbox],textarea[placeholder*="description" i]'),
        d.text,
      )
    if (d.link) await enter(body.locator('input[id*="link" i],input[placeholder*="link" i]'), d.link)
    return
  }
  if (p === 'instagram') return prepareInstagram(page, ctx)
  if (p === 'googlebusiness') {
    await action(body, /^(Add update|Add post|添加动态|添加帖子)$/i)
    const item =
      d.format === 'event'
        ? /^(Add event|Event|添加活动|活动)$/i
        : d.format === 'offer'
          ? /^(Add offer|Offer|添加优惠|优惠)$/i
          : /^(Add update|Update|添加动态|动态)$/i
    const dialog = body.locator('[role=dialog]').last()
    if (await dialog.getByText(item).first().isVisible()) await dialog.getByText(item).first().click()
    if (d.title)
      await enter(dialog.locator('input[aria-label*="title" i],input[placeholder*="title" i]'), d.title)
    await enter(dialog.locator(fieldSelector), d.text)
    await attach(dialog, ctx)
    return
  }
  if (p === 'bluesky') await navigate('/intent/compose')
  if (p === 'facebook')
    await (
      await unique(page.getByText(/^(What.s on your mind.*|分享新鲜事.*|你在想什么.*)$/i), '发帖入口')
    ).click()
  if (p === 'linkedin') await action(body, /^(Start a post.*|发起帖子.*|发布动态.*)$/i)
  if (p === 'threads') await action(body, /^(Create|New thread|New post|创建|新建串文|新建帖子)$/i)
  const dialog = body
    .locator('[role=dialog],dialog,[aria-modal=true],[data-testid="composePostView"]')
    .filter({ has: page.locator(fieldSelector) })
    .last()
  await dialog.waitFor({ timeout: 13000 })
  const parts = segments(d)
  for (const [i, text] of parts.entries()) {
    if (i > 0) await action(dialog, /^(Add (another post|to thread|a post)|添加串文|添加帖子)$/i)
    const fields = dialog.locator(fieldSelector).filter({ visible: true })
    await fields.nth(i).waitFor({ timeout: 8000 })
    if ((await fields.count()) !== i + 1) throw new Problem('编辑框数量不符，请在官网检查')
    if (text) await enter(fields.nth(i), text)
  }
  if (ctx.files.length && (await dialog.locator('input[type=file]').count()) === 0)
    await action(
      dialog,
      d.format === 'document'
        ? /^(Add a document|添加文档)$/i
        : /^(Add media|Photo\/video|Add photos|照片\/视频|添加媒体)$/i,
    )
  await attach(dialog, ctx)
}
