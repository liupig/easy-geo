import type { Locator, Page, Response } from 'playwright-core'
import { StepError, sleep } from './tools.ts'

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
export function videoResult(id: string, pathname: string, body: any) {
  const bili = id === 'bilibili'
  if (
    bili
      ? !/^\/x\/(?:vu|vupre|video)\/web\/add(?:\/v\d+)?\/?$/.test(pathname)
      : id !== 'douyin' || !/^\/web\/api\/media\/aweme\/create(?:_v\d+)?\/?$/.test(pathname)
  )
    return
  const code = bili ? body?.code : body?.status_code
  if (typeof code !== 'number') return
  if (code !== 0) {
    const msg = String(body?.status_msg || body?.message || body?.msg || '请检查创作中心')
      .replace(/https?:\/\/\S+|[a-zA-Z0-9_=-]{16,}|\d{11,}/g, '…')
      .slice(0, 110)
    return { error: '投稿接口返回 ' + code + '「' + msg + '」，请核实作品记录' }
  }
  if (bili && (/^BV[\da-zA-Z]{10}$/.test(body?.data?.bvid ?? '') || Number(body?.data?.aid) > 0))
    return { ok: true }
  if (
    !bili &&
    Number(body?.aweme?.aweme_id ?? body?.item_id ?? body?.data?.item_id ?? body?.aweme_id) > 0
  )
    return { ok: true }
}
export async function observeVideo(
  page: Page,
  id: string,
  submit: () => Promise<void>,
  ui: () => Promise<void>,
) {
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
        u.origin !== (id === 'bilibili' ? 'https://member.bilibili.com' : 'https://creator.douyin.com')
      )
        return
      if (!/\/web\/add|\/aweme\/create/.test(u.pathname)) return
      const result = videoResult(id, u.pathname, await r.json())
      if (result?.error) fail(new StepError(result.error))
      else if (result?.ok) accept()
    } catch {}
  }
  page.on('response', listener)
  signal.catch(() => {})
  try {
    await submit()
    await Promise.race([signal, ui()])
  } finally {
    page.off('response', listener)
  }
}
