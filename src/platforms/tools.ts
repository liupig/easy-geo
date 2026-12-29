import type { Page, Frame, Locator } from 'playwright-core'
import type { Draft, Kind } from '../shared.ts'
export class Expired extends Error {}
export class StepError extends Error {}
export type Editor = Page | Frame
export type PublishNotice = (message: string, state: 'verifying' | 'submitting') => void
export type ReceiptWatch = { verificationRequested: boolean; finished: boolean }
export type Adapter = {
  url: string
  manageUrl?: string
  otherUrl?: (kind: Kind) => string
  ready: string
  loginButton?: RegExp
  loginGate?: string
  verification?: { prompt: RegExp; timeout: number; message: string }
  draftSuccess?: RegExp
  prepare: (p: Page, d: Draft, files: string[], beforePublish: () => void) => Promise<Locator>
  success?: RegExp
  clickSubmit?: (p: Page, target: Locator, trial: boolean) => Promise<void>
  afterClick?: (p: Page) => Promise<void>
}

export const sleep = (n: number) => new Promise<void>((resolve) => setTimeout(resolve, n))
export const visible = (p: Editor, css: string) => p.locator(css).filter({ visible: true }).first()
// Many Vue templates render surrounding whitespace. Playwright regex matches raw text.
const trimmed = (re: RegExp) =>
  re.source.startsWith('^') && re.source.endsWith('$')
    ? new RegExp('^\\s*(?:' + re.source.slice(1, -1) + ')\\s*$', re.flags)
    : re
export const exact = (p: Editor, text: string | RegExp) =>
  p
    .getByText(typeof text === 'string' ? text : trimmed(text), { exact: true })
    .filter({ visible: true })
    .first()
export async function wait(l: Locator, label: string, timeout = 18000) {
  try {
    await l.waitFor({ state: 'visible', timeout })
    return l
  } catch {
    throw new StepError('未找到' + label + '，请检查账号权限或平台页面变化')
  }
}
export async function click(l: Locator, label: string, timeout = 12000) {
  await wait(l, label, timeout)
  try {
    await l.click({ timeout })
  } catch {
    throw new StepError('无法点击' + label + '，可能有弹窗或必填项')
  }
}
export async function button(p: Editor, pattern: RegExp, label = '发布按钮', timeout = 20000) {
  const l = p
    .locator('button,[role=button],a,span,div')
    .filter({ hasText: trimmed(pattern), visible: true })
    .last()
  const byRole = p.getByRole('button', { name: pattern }).filter({ visible: true }).last()
  await wait(l.or(byRole).last(), label, timeout)
  return (await byRole.isVisible()) ? byRole : l
}
export async function fill(p: Editor, css: string, value: string, label = '标题') {
  const l = await wait(visible(p, css), label)
  try {
    await l.fill(value, { timeout: 8000 })
  } catch {
    throw new StepError('无法填写' + label)
  }
  // Some editors mount controls from an iframe into the main page's shadow DOM.
  // Their DOM constructors belong to another window.
  const actual = await l.evaluate((e) =>
    e.matches('input,textarea') ? (e as HTMLInputElement | HTMLTextAreaElement).value : e.textContent,
  )
  if (actual?.trim() !== value.trim()) throw new StepError(label + '未完整写入，可能超长')
}
export const titleFields = 'input[placeholder*="标题"],textarea[placeholder*="标题"]'
export async function write(p: Editor, css: string, value: string, baijiahaoBody = false) {
  if (!value) return
  const l = await wait(visible(p, css), '正文编辑器', 30000)
  if (await l.evaluate((e) => e.matches('textarea,input'))) return fill(p, css, value, '正文')
  await l.click()
  await l.press('ControlOrMeta+a')
  const page = l.page()
  await page.keyboard.insertText(value)
  await sleep(300)
  const norm = (s: string) => s.replace(/[\s\u200b]/g, '')
  const actual = await l.evaluate((e) => e.textContent || '')
  const written = norm(actual)
  const expected = norm(value)
  // Baijiahao's UEditor appends a zero-width joiner as a caret marker.
  // Accept only one extra terminal marker. Never strip joiners from the draft.
  if (written !== expected && !(baijiahaoBody && written === expected + '\u200d'))
    throw new StepError('正文未完整写入，已停止提交')
}
export async function markdown(p: Editor, value: string) {
  const cm = visible(p, '.CodeMirror')
  await wait(
    cm.or(visible(p, '.cm-content, .bytemd-editor textarea,textarea#editor')).first(),
    'Markdown 编辑器',
  )
  if (!(await cm.isVisible()))
    return write(p, '.cm-content,.bytemd-editor textarea,textarea#editor', value)
  const ok = await cm.evaluate((el, v) => {
    const editor = (
      el as HTMLElement & { CodeMirror?: { setValue: (s: string) => void; getValue: () => string } }
    ).CodeMirror
    editor?.setValue(v)
    return editor?.getValue().replace(/\r/g, '') === v.replace(/\r/g, '')
  }, value)
  if (!ok) throw new StepError('无法写入 Markdown')
}
export async function upload(p: Editor, files: string[], type: 'video' | 'photo') {
  const pattern = type === 'video' ? 'video' : 'image'
  const expected = p
    .locator(
      'input[type=file][accept*="' +
        pattern +
        '" i],input[type=file][accept*="' +
        (type === 'video' ? '.mp4' : '.jpg') +
        '" i]',
    )
    .first()
  const any = p.locator('input[type=file]').first()
  try {
    await any.waitFor({ state: 'attached', timeout: 25000 })
    const input = (await expected.count()) ? expected : any
    if (files.length > 1 && (await input.getAttribute('multiple')) === null)
      throw new StepError('平台当前仅允许上传单张图片')
    await input.setInputFiles(files, { timeout: 120000 })
  } catch (e) {
    if (e instanceof StepError) throw e
    throw new StepError('未能将素材交给上传控件')
  }
}
export async function photos(p: Page, css: string, count: number) {
  const previews = p.locator(css).filter({ visible: true })
  await wait(previews.nth(count - 1), '全部配图预览', 90000)
  const until = Date.now() + 90000
  while (Date.now() < until) {
    if (await exact(p, /^(图片)?上传失败.*$/).isVisible()) throw new StepError('部分图片上传失败')
    if (!(await exact(p, /^上传中[.。…]*$/).isVisible()) && (await previews.count()) >= count) return
    await sleep(500)
  }
  throw new StepError('配图未全部上传')
}
export async function uploaded(p: Editor, ok: RegExp, timeout = 1200000) {
  const until = Date.now() + timeout
  while (Date.now() < until) {
    if (await exact(p, /^(视频)?(上传失败|转码失败|处理失败|格式不支持|重新上传失败).*$/).isVisible())
      throw new StepError('平台拒绝了素材，请检查大小和格式')
    if (
      (await exact(p, ok).isVisible()) &&
      !(await exact(
        p,
        /^(上传中[.。…]*|取消上传|文件解析中.*|正在处理.*|(上传中\s*)?\d{1,2}(\.\d+)?%)$/,
      ).isVisible())
    )
      return
    if ('isDetached' in p ? p.isDetached() : p.isClosed()) throw new StepError('上传页面已关闭')
    await sleep(750)
  }
  throw new StepError('等待素材处理完成超时')
}
export async function waitEnabled(l: Locator, timeout = 45000) {
  const until = Date.now() + timeout
  do {
    if (
      (await l.isVisible()) &&
      (await l.isEnabled()) &&
      !/disabled|loading/i.test((await l.getAttribute('class')) || '')
    )
      return
    await sleep(500)
  } while (Date.now() < until)
  throw new StepError('发布按钮不可用，请检查必填项和素材')
}
export async function confirmDialog(p: Page, pattern: RegExp) {
  const confirm = p
    .locator('[role=dialog],.modal,.ant-modal,.el-dialog,.semi-modal,.d-modal,.cheetah-modal')
    .getByRole('button', { name: pattern })
    .filter({ visible: true })
    .last()
  if (
    await confirm.waitFor({ timeout: 3000 }).then(
      () => true,
      () => false,
    )
  )
    await click(confirm, '提交确认')
}
export const loginURL = (url: string) =>
  /\/(newlogin|login(?:\.html)?|sign_?in|passport|userAuth\/index)(?:[/?#]|$)|^https:\/\/(passport|account)\./i.test(
    url,
  )
export async function gated(p: Page, a: Adapter) {
  return (
    loginURL(p.url()) ||
    !!(a.loginGate && (await visible(p, a.loginGate).isVisible())) ||
    (await exact(p, /^(扫码登录|验证码登录|立即登录|短信登录|登录\/注册)$/).isVisible())
  )
}
export const challenge = (p: Page) =>
  exact(p, /^(请完成安全验证|请完成下列验证|请拖动滑块.*|请按住滑块.*|请进行身份验证|请完成验证后继续)$/)
export async function ensureEditor(p: Page, adapter: Adapter, url: string) {
  const until = Date.now() + 32000
  while (Date.now() < until) {
    if (await gated(p, adapter)) throw new Expired('请在账号管理中重新登录')
    if (await challenge(p).isVisible()) throw new Expired('平台要求额外验证，请重新登录')
    if (await ready(p, adapter, url)) return
    await sleep(500)
  }
  throw new StepError('无法确认创作页已就绪，请检查账号权限和网络')
}
export async function ready(p: Page, a: Adapter, url: string) {
  if (!p.url().startsWith(new URL(url).origin + '/') || (await gated(p, a))) return false
  for (const frame of p.frames()) {
    if (frame !== p.mainFrame() && !frame.url().startsWith(new URL(url).origin + '/')) continue
    const matched = frame.locator(a.ready)
    if (
      (await matched.filter({ visible: true }).first().isVisible()) ||
      (await matched.and(frame.locator('input[type=file]')).count())
    )
      return true
  }
  return false
}
export const successText =
  /^\s*(?:恭喜[你您][，,！! ]*)?(?:视频|作品|文章|笔记|微博|动态|稿件|内容)?(?:发布成功|投稿成功|发送成功|提交成功(?:，正在审核中(?:\.{3}|…)?)?|发表成功|已成功发布|已提交审核|发布成功，审核中)[！!。]?\s*$/
async function platformTextVisible(p: Page, url: string, signal: RegExp) {
  const origin = new URL(url).origin + '/'
  for (const frame of p.frames()) {
    if (!frame.url().startsWith(origin)) continue
    const found = await frame
      .getByText(signal)
      .filter({ visible: true })
      .evaluateAll((nodes) =>
        nodes.some(
          (n) =>
            !n.closest(
              '[contenteditable],textarea,.CodeMirror,.cm-editor,article,.editor-content,button,[role=button]',
            ),
        ),
      )
      .catch(() => false)
    if (!found) continue
    if (frame === p.mainFrame()) return true
    const host = await frame.frameElement().catch(() => null)
    if (host) {
      try {
        if (await host.isVisible().catch(() => false)) return true
      } finally {
        await host.dispose()
      }
    }
  }
  return false
}
export const successVisible = (p: Page, url: string, signal = successText) =>
  platformTextVisible(p, url, signal)
export async function receipt(
  p: Page,
  a: Adapter,
  original: string,
  timeout = 40000,
  draftSignal?: RegExp,
  notice?: PublishNotice,
  watch?: Readonly<ReceiptWatch>,
) {
  let until = Date.now() + timeout
  let verifying = false
  let verifyUntil = 0
  let promptSeen = false
  while (Date.now() < until) {
    if (watch?.finished) return
    if (p.isClosed()) break
    if (
      !draftSignal &&
      a.success &&
      p.url() !== original &&
      new URL(p.url()).origin === new URL(original).origin &&
      a.success.test(new URL(p.url()).pathname)
    )
      return
    if (await successVisible(p, original, draftSignal)) return
    const prompt = a.verification && (await platformTextVisible(p, original, a.verification.prompt))
    if (watch?.finished) return
    if (prompt) promptSeen = true
    if (a.verification && (prompt || (watch?.verificationRequested && !promptSeen))) {
      if (!verifying) {
        // Refreshing a QR code must not restart the verification budget.
        verifyUntil ||= Date.now() + a.verification.timeout
        until = verifyUntil
        verifying = true
        const deadline = new Date(until).toLocaleTimeString('zh-CN', { hour12: false })
        notice?.(a.verification.message + ' 验证截止时间为 ' + deadline + '。', 'verifying')
        await p.bringToFront().catch(() => {})
      }
      await sleep(500)
      continue
    }
    if (verifying) {
      // Closing the dialog is not proof of verification or of a successful post.
      verifying = false
      until = Date.now() + timeout
      notice?.('扫码提示已关闭，正在等待平台回执，请勿再次发布。', 'submitting')
    }
    if (await challenge(p).isVisible()) throw new StepError('平台要求二次验证，提交结果待核实')
    const alert = visible(
      p,
      '[role=alert], .el-message--error, .ant-message-error, .semi-toast-error, .byte-message-error, .cheetah-message-error, .toaster-v2-wrp.error, .toaster-v2-wrp.warning',
    )
    if (await alert.isVisible()) {
      const text = (await alert.innerText()).trim()
      if (
        /失败|错误|请先|请选择|不能为空|不符合|超出|请填写|未通过|不支持|开小差|请稍后|正在请求校验|频繁|请完成|已达上限|请勿重复|无法投稿|限制投稿/.test(
          text,
        )
      ) {
        throw new StepError('平台提示「' + text.slice(0, 100) + '」，请核实是否提交')
      }
    }
    await sleep(250)
  }
  if (verifyUntil) {
    const reason = p.isClosed()
      ? '创作窗口已关闭'
      : verifying
        ? '等待本人扫码验证超时'
        : '扫码提示已关闭'
    throw new StepError(reason + '，未取得投稿回执。请先核对作品管理，避免重复发布')
  }
  throw new StepError('未收到明确的成功回执，请先核实平台记录，避免重复发布')
}
