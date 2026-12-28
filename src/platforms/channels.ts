import type { Page } from 'playwright-core'
import { channelsTitleIssue } from './channelsTitle.ts'
import { type PlatformModule, withTags } from './definition.ts'
import {
  button,
  click,
  exact,
  fill,
  StepError,
  upload,
  wait,
  write,
  sleep,
  type Editor,
} from './tools.ts'

const videoInput =
  'input[type=file][accept*="video" i],input[type=file][accept*="mp4" i],.upload-container input[type=file]'
const url = 'https://channels.weixin.qq.com/platform/post/create'
const shortTitle = 'input[placeholder*="短标题"],input[placeholder*="填写标题"],.short-title input'
async function form(p: Page): Promise<Editor> {
  let entered = false
  const until = Date.now() + 30000
  while (Date.now() < until) {
    for (const frame of p.frames()) {
      if (
        frame.url().startsWith('https://channels.weixin.qq.com/') &&
        (await frame.locator(videoInput).count())
      )
        return frame
    }
    if (!entered) {
      for (const frame of p.frames()) {
        if (!frame.url().startsWith('https://channels.weixin.qq.com/')) continue
        // Accounts with no posts have the same entry in both the header and the empty state.
        const create = frame
          .getByRole('button', { name: '发表视频', exact: true })
          .filter({ visible: true })
          .first()
        if (!(await create.isVisible().catch(() => false))) continue
        await click(create, '进入视频号发表页')
        entered = true
        break
      }
    }
    await sleep(300)
  }
  throw new StepError('未能进入视频号视频上传页')
}

// The processed landscape cover switches to horizontal-center. Ignore the
// filmstrip, blurred background and the second preview throughout the upload.
const cover =
  '.cover-preview-wrap img:is(.cover-img-vertical,.cover-img-horizontal,.cover-img-horizontal-center)'
async function readyForFile(editor: Editor) {
  const picker = editor
    .locator('.ant-upload-drag')
    .filter({ has: editor.locator(videoInput) })
    .first()
  if (!(await picker.count())) return
  await wait(picker, '视频号上传区域')
  await wait(
    editor.locator('.input-editor[contenteditable],textarea[placeholder*="描述"]').first(),
    '视频号描述框',
  )
  // The SPA mounts the input before its asynchronous uploader is ready. There
  // is no ready indicator on the picker. Early file changes can stall at 0%.
  await sleep(7000)
  if (!(await picker.isVisible()) || !(await picker.locator(videoInput).first().isEnabled()))
    throw new StepError('视频号上传控件尚未就绪，未选择文件')
}
export async function waitChannelsVideo(editor: Editor, timeout = 1200000) {
  const until = Date.now() + timeout
  const pending = editor.locator('.media-progress, .upload-progress').filter({ visible: true })
  const submit = editor
    .getByRole('button', { name: /^(发\s*表|发\s*布)$/ })
    .filter({ visible: true })
    .first()
  const complete = exact(editor, /^(视频)?(上传成功|上传完成|替换视频|更换视频)$/)
  let zeroSince = 0
  while (Date.now() < until) {
    if (
      await exact(editor, /^(视频)?(上传失败|转码失败|处理失败|格式不支持|重新上传失败).*$/).isVisible()
    )
      throw new StepError('视频号拒绝了素材，未发表')
    if (await pending.count()) {
      const atZero = await pending
        .locator('.ant-progress-text')
        .filter({ hasText: /^\s*0(?:\.0+)?%\s*$/ })
        .first()
        .isVisible()
      zeroSince = atZero ? zeroSince || Date.now() : 0
      if (zeroSince && Date.now() - zeroSince >= 180000)
        throw new StepError('视频号上传进度连续 3 分钟停在 0%，未发表，请检查网络后重试')
    } else if (!(await exact(editor, /^(取消上传|上传中.*|文件解析中.*|正在处理.*)$/).isVisible())) {
      zeroSince = 0
      if (await complete.isVisible()) return
      // The current editor keeps a blob: video even after upload. Only the remote
      // cover and enabled publish control distinguish it from the local preview.
      const remote = await editor
        .locator(cover)
        .filter({ visible: true })
        .evaluateAll((els) =>
          (els as HTMLImageElement[]).some(
            (el) => el.complete && el.naturalWidth > 0 && /^https:\/\//.test(el.currentSrc || el.src),
          ),
        )
      if (
        remote &&
        (await submit.isVisible()) &&
        (await submit.isEnabled()) &&
        !/disabled|loading/.test((await submit.getAttribute('class')) || '')
      )
        return
    }
    await sleep(450)
  }
  if (await pending.count()) {
    const percent = (await pending.first().innerText()).match(/\d{1,3}(?:\.\d+)?%/)?.[0]
    throw new StepError('视频号上传超时' + (percent ? '，最后进度 ' + percent : '') + '，未发表')
  }
  throw new StepError('视频号未确认上传完成，请检查封面和发表按钮状态，未发表')
}
export const channels: PlatformModule = {
  name: '微信视频号',
  icon: 'channels.png',
  group: 'video',
  url,
  manageUrl: 'https://channels.weixin.qq.com/platform/post/list',
  formats: {
    video: {
      titleLabel: '短标题',
      titleMin: 6,
      titleMax: 16,
      textLimit: 1000,
      bodyMax: 1000,
      style: '短标题用 6 到 16 字，分隔请用空格，不能用间隔号或逗号。用适合转发给朋友的口吻介绍画面。',
      unmanaged: ['原创和授权声明', '自定义封面', '位置与定时发表'],
    },
  },
  ready: videoInput + ',button:has-text("发表视频")',
  loginGate: 'iframe[src*="open.weixin.qq.com/connect/qrconnect"],.login-qrcode-wrap',
  async prepare(p, d, files) {
    // A retry can still carry a snapshot saved before local validation changed.
    const issue = channelsTitleIssue(d.title)
    if (issue) throw new StepError(issue)
    const editor = await form(p)
    await readyForFile(editor)
    if (await editor.locator(cover).filter({ visible: true }).count())
      throw new StepError('视频号编辑区已有视频，请确认原稿后再上传')
    await upload(editor, files, 'video')
    await waitChannelsVideo(editor)
    await fill(editor, shortTitle, d.title, '短标题')
    await editor.locator(shortTitle).filter({ visible: true }).first().press('Tab')
    const error = editor
      .locator('.post-short-title-wrap .error-title,.form-item:has(.post-short-title-wrap) .error-title')
      .filter({ visible: true })
      .first()
    if (await error.isVisible())
      throw new StepError('视频号短标题校验失败，' + (await error.innerText()).trim().slice(0, 100))
    await write(
      editor,
      '.input-editor[contenteditable]:not([contenteditable=false]),.input-editor [contenteditable]:not([contenteditable=false]),textarea[placeholder*="描述"]',
      withTags(d),
    )
    return button(editor, /^(发\s*表|发\s*布)$/)
  },
}
