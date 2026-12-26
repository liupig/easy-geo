import type { Page, Frame, Locator } from 'playwright-core'
import type { Draft, Kind } from '../shared.ts'
export class Expired extends Error {}
export class StepError extends Error {}
export type Editor = Page | Frame
export type Adapter = {
  url: string
  otherUrl?: (kind: Kind) => string
  ready: string
  loginButton?: RegExp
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
  const actual = await l.evaluate((e) =>
    e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement ? e.value : e.textContent,
  )
  if (actual?.trim() !== value.trim()) throw new StepError(label + '未完整写入，可能超长')
}
export const titleFields = 'input[placeholder*="标题"],textarea[placeholder*="标题"]'
export async function write(p: Editor, css: string, value: string) {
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
  if (norm(actual) !== norm(value)) throw new StepError('正文未完整写入，已停止提交')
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
        '"],input[type=file][accept*="' +
        (type === 'video' ? '.mp4' : '.jpg') +
        '"]',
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
      !(await exact(p, /^(上传中[.。…]*|取消上传|文件解析中.*)$/).isVisible())
    )
      return
    if ('isDetached' in p && p.isDetached()) throw new StepError('上传页面已关闭')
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
    .locator('[role=dialog],.modal,.ant-modal,.el-dialog,.semi-modal,.d-modal')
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
  /\/(newlogin|login|signin|passport)(?:[/?#]|$)|^https:\/\/(passport|account)\./i.test(url)
export const challenge = (p: Page) =>
  exact(p, /^(请完成安全验证|请完成下列验证|请拖动滑块.*|请按住滑块.*|请进行身份验证|请完成验证后继续)$/)
export async function ensureEditor(p: Page, adapter: Adapter, url: string) {
  const until = Date.now() + 32000
  while (Date.now() < until) {
    if (
      loginURL(p.url()) ||
      (await exact(p, /^(扫码登录|验证码登录|立即登录|短信登录|登录\/注册)$/).isVisible())
    )
      throw new Expired('请在账号管理中重新登录')
    if (await challenge(p).isVisible()) throw new Expired('平台要求额外验证，请重新登录')
    if (await ready(p, adapter, url)) return
    await sleep(500)
  }
  throw new StepError('无法确认创作页已就绪，请检查账号权限和网络')
}
export async function ready(p: Page, a: Adapter, url: string) {
  if (loginURL(p.url()) || !p.url().startsWith(new URL(url).origin + '/')) return false
  if (await exact(p, /^(扫码登录|验证码登录|立即登录|短信登录|登录\/注册)$/).isVisible()) return false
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
  /^\s*(?:恭喜[你您][，,！! ]*)?(?:视频|作品|文章|笔记|微博|动态|稿件|内容)?(?:发布成功|投稿成功|发送成功|提交成功|发表成功|已成功发布|已提交审核|发布成功，审核中)[！!。]?\s*$/
export async function successVisible(p: Page, url: string) {
  for (const frame of p.frames()) {
    if (!frame.url().startsWith(new URL(url).origin + '/')) continue
    const toast = frame.getByText(successText).filter({ visible: true })
    if (
      await toast
        .evaluateAll((nodes) =>
          nodes.some(
            (n) =>
              !n.closest('[contenteditable],textarea,.CodeMirror,.cm-editor,article,.editor-content'),
          ),
        )
        .catch(() => false)
    )
      return true
  }
  return false
}
export async function receipt(
  p: Page,
  a: Adapter,
  original: string,
  timeout = 40000,
  notice?: (message: string) => void,
) {
  let until = Date.now() + timeout
  let verifying = false
  const douyin = original.startsWith('https://creator.douyin.com/')
  while (Date.now() < until) {
    if (p.isClosed()) break
    if (
      a.success &&
      p.url() !== original &&
      new URL(p.url()).origin === new URL(original).origin &&
      a.success.test(new URL(p.url()).pathname)
    )
      return
    if (await successVisible(p, original)) return
    if (douyin) {
      const prompt = p
        .getByText(/请使用.{0,8}抖音.{0,12}扫码验证|请使用抖音扫码验证/)
        .filter({ visible: true })
        .first()
      if (await prompt.isVisible()) {
        if (!verifying) {
          verifying = true
          until = Date.now() + 300000
          notice?.('抖音要求本人验证。请用抖音 App 扫描创作窗口的二维码，无需再次点击发布。')
          await p.bringToFront().catch(() => {})
        }
        await sleep(500)
        continue
      }
    }
    if (await challenge(p).isVisible()) throw new StepError('平台要求二次验证，提交结果待核实')
    const alert = visible(
      p,
      '[role=alert], .el-message--error, .ant-message-error, .semi-toast-error, .byte-message-error, .toaster-v2-wrp.error, .toaster-v2-wrp.warning',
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
  if (verifying)
    throw new StepError('抖音要求本人扫码验证，未取得投稿回执。请先核对作品管理，避免重复发布')
  throw new StepError('未收到明确的成功回执，请先核实平台记录，避免重复发布')
}
