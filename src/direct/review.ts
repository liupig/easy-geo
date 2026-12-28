import { randomUUID } from 'node:crypto'
import type { Page } from 'playwright-core'
import { z } from 'zod'
import { Problem } from '../workspace/errors.ts'
import type { BrowserSite, DirectResult, Overview } from './catalog.ts'
import { onSite, root, studioUploadDialog } from './web-sites.ts'

type Info = NonNullable<Overview['editors']>[number]
type Rect = { x: number; y: number; width: number; height: number }
type Session = {
  info: Info
  site: BrowserSite
  page: Page
  url: string
  scope: string
  busy: boolean
  clicked?: (done?: boolean) => void
  frame?: { id: string; clip: Rect; at: number }
}
const point = z.number().finite().min(0).lt(1)
const command = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('frame') }),
  z.strictObject({ type: z.literal('finish') }),
  z.strictObject({ type: z.literal('click'), frame: z.uuid(), x: point, y: point }),
  z.strictObject({
    type: z.literal('scroll'),
    frame: z.uuid(),
    x: point,
    y: point,
    dy: z.number().int().min(-800).max(800),
  }),
])
const expired = () => new Problem('该编辑器已关闭或超时，请查看本次发布记录。', 409)
const changed = () => new Problem('官网页面已变化，操作未执行。请刷新画面后再核对。', 409)
const sensitive =
  'input[type=password]:visible,input[autocomplete=one-time-code]:visible,input[autocomplete=username]:visible,iframe[src*="captcha"]:visible'
const dialogs = '[role=dialog],dialog,[aria-modal=true],[data-testid=composePostView]'
function scope(site: BrowserSite, result: DirectResult, page: Page, owner: string) {
  const url = new URL(page.url())
  if (site === 'youtube' && ['post', 'photo'].includes(result.format)) {
    if (
      url.origin !== 'https://www.youtube.com' ||
      url.pathname.replace(/\/$/, '') !== '/channel/' + owner + '/posts'
    )
      throw changed()
    return 'ytd-backstage-post-dialog-renderer'
  }
  if (!onSite(site, page)) throw changed()
  if (site === 'youtube') {
    if (!url.pathname.startsWith('/channel/' + owner + '/') && url.pathname !== '/channel/' + owner)
      throw changed()
    return studioUploadDialog
  }
  if (site === 'x') {
    if (url.pathname !== '/compose/post') throw changed()
    return '[role=dialog]:has([data-testid^="tweetTextarea_"])'
  }
  if (site === 'tiktok' && url.origin === root.tiktok && url.pathname === '/tiktokstudio/upload')
    return 'body'
  if (site === 'pinterest' && url.origin === root.pinterest && url.pathname === '/pin-creation-tool/')
    return 'body'
  return dialogs
}

// The operator sees only a live, already prepared editor. No arbitrary navigation,
// browser protocol, credentials, filesystem access or generic keyboard commands.
async function region(s: Session) {
  const { page } = s
  if (page.isClosed() || Date.now() >= s.info.expires) throw expired()
  if (page.url() !== s.url || (await page.locator(sensitive).count())) throw changed()
  const size = page.viewportSize()
  const editor = page.locator(s.scope).filter({ visible: true }).last()
  const bounds = await editor.boundingBox({ timeout: 1400 }).catch(() => null)
  if (!bounds || !size || page.url() !== s.url) throw changed()
  const x = Math.max(0, Math.floor(bounds.x)),
    y = Math.max(0, Math.floor(bounds.y))
  const width = Math.min(size.width, Math.ceil(bounds.x + bounds.width)) - x
  const height = Math.min(size.height, Math.ceil(bounds.y + bounds.height)) - y
  if (width < 80 || height < 40) throw changed()
  if (
    s.site === 'youtube' &&
    s.scope === studioUploadDialog &&
    !(await editor.evaluate((el, point) => el.contains(document.elementFromPoint(point.x, point.y)), {
      x: x + width / 2,
      y: y + height / 2,
    }))
  )
    throw changed()
  return { clip: { x, y, width, height }, editor }
}

export class EditorReviews {
  private live = new Map<string, Session>()
  list() {
    return [...this.live.values()]
      .filter((s) => !s.page.isClosed() && s.info.expires > Date.now())
      .map((s) => s.info)
  }
  present(
    result: DirectResult,
    site: BrowserSite,
    page: Page,
    owner: string,
    clicked?: (done?: boolean) => void,
  ) {
    const { id, network, format, label } = result
    if (network !== site || result.state !== 'sending' || this.live.has(id)) throw changed()
    const info = {
      id,
      network,
      format,
      label,
      expires: Date.now() + (site === 'facebook' && format === 'group' ? 300000 : 600000),
    }
    const session = {
      page,
      info,
      site,
      url: page.url(),
      scope: scope(site, result, page, owner),
      busy: false,
      clicked,
    }
    this.live.set(id, session)
    page.once('close', () => this.drop(id))
  }
  drop(id: string) {
    this.live.delete(id)
  }
  async handle(id: string, body: unknown) {
    const c = command.parse(body)
    const s = this.live.get(id)
    if (!s || s.page.isClosed() || s.info.expires <= Date.now()) throw expired()
    if (s.busy) throw new Problem('正在更新编辑器，请稍候。', 409)
    s.busy = true
    try {
      if (c.type === 'finish') {
        this.drop(id)
        await s.page.close().catch(() => {})
        return { closed: true }
      }
      const { clip, editor } = await region(s)
      if (c.type === 'frame') {
        const bytes = await s.page.screenshot({
          type: 'jpeg',
          quality: 79,
          clip,
          scale: 'css',
          timeout: 5000,
        })
        if (this.live.get(id) !== s || JSON.stringify((await region(s)).clip) !== JSON.stringify(clip))
          throw changed()
        s.frame = { id: randomUUID(), clip, at: Date.now() }
        return { frame: s.frame.id, jpeg: bytes.toString('base64') }
      }
      const frame = s.frame
      if (
        !frame ||
        frame.id !== c.frame ||
        Date.now() - frame.at > 15000 ||
        JSON.stringify(frame.clip) !== JSON.stringify(clip)
      )
        throw changed()
      s.frame = undefined
      const x = clip.x + Math.floor(clip.width * c.x),
        y = clip.y + Math.floor(clip.height * c.y)
      const action = await editor.evaluate(
        (el, { x, y, click }) => {
          const node = document.elementFromPoint(x, y)
          const ok =
            !!node &&
            el.contains(node) &&
            (!click ||
              !node.closest(
                'a[href],iframe,input[type=file],input[type=password],input[autocomplete=one-time-code],label:has(input[type=file])',
              ))
          if (!ok) return false
          if (node?.closest('#done-button')) return 'done'
          const button = node?.closest('button, [role=button]')
          return button && /^(发布|發佈|發布|Post|Publish)$/i.test(button.textContent?.trim() ?? '')
            ? 'post'
            : 'other'
        },
        { x, y, click: c.type === 'click' },
      )
      if (!action || s.page.url() !== s.url || this.live.get(id) !== s) throw changed()
      if (c.type === 'click') {
        await s.page.mouse.click(x, y)
        s.clicked?.(action === 'done')
        if (s.site === 'youtube' && action !== 'other') return { ok: true, checking: true }
      } else {
        await s.page.mouse.move(x, y)
        await s.page.mouse.wheel(0, c.dy)
      }
      return { ok: true }
    } catch (e) {
      if (e instanceof Problem) throw e
      throw changed()
    } finally {
      s.busy = false
    }
  }
}
