import type { Locator, Page, Response } from 'playwright-core'
import { type ReceiptWatch, StepError, sleep } from './tools.ts'

export const douyinQrPrompt =
  /请(?:使用|用|打开)\s*[「“【"]?\s*抖音\s*(?:app|客户端)?\s*[」”】"]?\s*(?:扫码|扫描二维码)\s*(?:进行|完成)?(?:安全|身份|本人)?验证/i

// Restrict matching to chips next to the input. Suggested tags and the title also contain these words.
async function hasTag(input: Locator, text: string) {
  return input.evaluate((el, value) => {
    let scope = el.parentElement
    for (let depth = 0; scope && depth < 7; depth++, scope = scope.parentElement) {
      const raw = scope.innerText
      if (raw.length > 2500) break
      const chosen = raw.split(/还可以添加|最多添加|推荐标签|参与话题/)[0]
      if (chosen.split(/\n/).some((t) => t.trim() === value)) return true
      if (/还可以添加|推荐标签|参与话题/.test(raw)) break
    }
    return false
  }, text)
}
export async function addBiliTags(tag: Locator, tags: string[], timeout = 13000) {
  for (const value of tags) {
    if (await hasTag(tag, value)) continue
    await tag.fill(value)
    await tag.press('Enter')
    const until = Date.now() + timeout
    while (!(await hasTag(tag, value))) {
      if (Date.now() >= until) throw new StepError('B 站未确认标签「' + value + '」，已停止投稿')
      await sleep(160)
    }
  }
  for (const value of tags)
    if (!(await hasTag(tag, value))) throw new StepError('B 站标签缺失「' + value + '」，已停止投稿')
}

export async function waitDouyinChecks(page: Page, timeout = 200000) {
  const until = Date.now() + timeout
  const pending = page
    .getByText(
      /^(?:(?:作品|封面|视频|快速)?检测中|(?:封面|视频)?上传中|正在上传封面|作品检测进行中)\s*[.。…\d%\s]*$/,
    )
    .filter({ visible: true })
  const error = page
    .getByText(
      /^(?:封面上传失败|视频上传失败|封面检测未通过|作品检测未通过|作品存在违规|暂不支持发布|请重新上传封面)/,
    )
    .filter({ visible: true })
  let quiet = 0
  do {
    if (await error.first().isVisible())
      throw new StepError('抖音提示「' + (await error.first().innerText()).slice(0, 65) + '」，未提交')
    if (await pending.count()) quiet = 0
    else if (++quiet >= 3) return
    await sleep(420)
  } while (Date.now() < until)
  throw new StepError('抖音仍在上传或检测作品、封面，暂未提交')
}
import { fromWork } from '../workspace/work-link.ts'
import type { WorkLink } from '../workspace/contracts.ts'
function safeId(value: unknown) {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) return
  if (/^[1-9]\d{0,30}$/.test(String(value))) return String(value)
}
export function videoResult(id: string, pathname: string, body: any) {
  const dynamic = id === 'bilibiliDynamic'
  const bili = id === 'bilibili' || dynamic
  if (
    dynamic
      ? pathname !== '/x/dynamic/feed/create/dyn'
      : bili
        ? !/^\/x\/(?:vu|vupre|video)\/web\/add(?:\/v\d+)?\/?$/.test(pathname)
        : id !== 'douyin' || !/^\/web\/api\/media\/aweme\/create(?:_v\d+)?\/?$/.test(pathname)
  )
    return
  const code = bili ? body?.code : body?.status_code
  // A challenge can arrive before the page renders its QR dialog. Keep listening for the final receipt.
  if (!bili && code !== 0 && douyinQrPrompt.test(body?.status_msg || body?.message || body?.msg || ''))
    return { verificationRequested: true }
  if (typeof code !== 'number') return
  if (code !== 0) {
    const msg = String(body?.status_msg || body?.message || body?.msg || '请检查创作中心')
      .replace(/https?:\/\/\S+|[a-zA-Z0-9_=-]{16,}|\d{11,}/g, '…')
      .slice(0, 110)
    return { error: '投稿接口返回 ' + code + '「' + msg + '」，请核实作品记录' }
  }
  if (dynamic) {
    const workId = safeId(body?.data?.dyn_id_str ?? body?.data?.dyn_id)
    if (workId) return { ok: true, link: { workId, url: 'https://t.bilibili.com/' + workId } }
    return
  }
  const workId = bili
    ? /^BV[\da-zA-Z]{10}$/.test(body?.data?.bvid ?? '')
      ? String(body.data.bvid)
      : safeId(body?.data?.aid)
    : safeId(body?.aweme?.aweme_id ?? body?.item_id ?? body?.data?.item_id ?? body?.aweme_id)
  if (workId) return { ok: true, link: fromWork(bili ? 'bilibili' : 'douyin', workId) }
}
export async function observePublish(
  page: Page,
  id: 'bilibili' | 'douyin' | 'bilibiliDynamic',
  submit: () => Promise<void>,
  ui: (watch: Readonly<ReceiptWatch>) => Promise<void>,
  proof?: (link: WorkLink) => void,
) {
  const watch: ReceiptWatch = { verificationRequested: false, finished: false }
  let accept!: () => void, fail!: (e: Error) => void
  const signal = new Promise<void>((resolve, reject) => {
    accept = resolve
    fail = reject
  })
  // Install before the click, even for responses faster than Playwright's click completion.
  const listener = async (r: Response) => {
    try {
      const u = new URL(r.url())
      if (
        r.request().method() !== 'POST' ||
        u.origin !==
          (id === 'bilibiliDynamic'
            ? 'https://api.bilibili.com'
            : id === 'bilibili'
              ? 'https://member.bilibili.com'
              : 'https://creator.douyin.com')
      )
        return
      if (
        id === 'bilibiliDynamic'
          ? u.pathname !== '/x/dynamic/feed/create/dyn'
          : !/\/web\/add|\/aweme\/create/.test(u.pathname)
      )
        return
      const raw = await r.text()
      const result = videoResult(
        id,
        u.pathname,
        JSON.parse(
          raw.replace(/("(?:dyn_id|aid|aweme_id|item_id)"\s*:\s*)(\d{16,})(?=\s*[,}])/g, '$1"$2"'),
        ),
      )
      if (watch.finished) return
      if (result?.verificationRequested) watch.verificationRequested = true
      else if (result?.error) fail(new StepError(result.error))
      else if (result?.ok) {
        try {
          proof?.(result.link)
          accept()
        } catch {
          fail(new StepError('作品凭据未能保存，请核对平台记录'))
        }
      }
    } catch {}
  }
  page.on('response', listener)
  signal.catch(() => {})
  try {
    await submit()
    await Promise.race([signal, ui(watch).then(() => (proof ? sleep(750) : undefined))])
  } finally {
    watch.finished = true
    page.off('response', listener)
  }
}
