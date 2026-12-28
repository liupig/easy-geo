import { type PlatformModule, withTags } from './definition.ts'
import {
  button,
  StepError,
  click,
  exact,
  fill,
  titleFields,
  upload,
  uploaded,
  visible,
  write,
  confirmDialog,
  wait,
} from './tools.ts'
import { douyinQrPrompt, waitDouyinChecks } from './videoChecks.ts'

export const douyin: PlatformModule = {
  name: '抖音',
  icon: 'douyin.ico',
  group: 'video',
  formats: {
    video: {
      cover: 'optional',
      style: '标题用一句提问，引出一个具体画面或动作。描述简短有节奏，话题紧扣内容。',
      textLimit: 1000,
      unmanaged: [
        '自主声明',
        '视频章节',
        '关联活动与合集',
        '同时发布到其他账号',
        '可见范围、下载权限与发布时间',
      ],
      titleMax: 30,
      bodyMax: 1000,
    },
  },
  url: 'https://creator.douyin.com/creator-micro/content/upload',
  manageUrl: 'https://creator.douyin.com/creator-micro/content/manage',
  verification: {
    prompt: douyinQrPrompt,
    timeout: 300000,
    message: '请用抖音 App 扫描下方官网二维码，在手机上确认后等待回执，无需再次点击发布。',
  },
  ready: 'input[type=file][accept*="video"],input[type=file][accept*="mp4"], [class*="upload-btn"]',
  async prepare(p, d, files) {
    await upload(p, files.slice(0, 1), 'video')
    await uploaded(p, /^(重新上传|上传成功|更换视频|替换视频|上传完成)$/)
    await fill(p, titleFields, d.title)
    await write(
      p,
      '.zone-container[contenteditable=true],.zone-container [contenteditable=true], [data-placeholder*="描述"][contenteditable],.editor-kit-container [contenteditable=true]',
      withTags(d),
    )
    await visible(p, titleFields).click()
    await p.keyboard.press('Escape')
    const info = p.getByRole('button', { name: '我知道了', exact: true })
    if ((await exact(p, '视频预览功能').isVisible()) && (await info.count()) === 1)
      await click(info, '关闭预览提示')
    // Empty slots also contain blurred placeholder images. Only act on the explicit prompt.
    const slots = p.getByText('选择封面', { exact: true }).filter({ visible: true })
    if (d.cover && ((await slots.count()) !== 2 || files.length !== 2))
      throw new StepError('未找到可设置的横封面，已停止提交')
    if ((await slots.count()) === 2) {
      const horizontal = p
        .locator('[class*="coverControl-"]')
        .filter({ hasText: '横封面', visible: true })
      const named = horizontal.getByText('选择封面', { exact: true })
      await click((await named.count()) === 1 ? named : slots.first(), '打开横封面')
      const panel = p.getByRole('dialog').filter({ hasText: '设置横封面', visible: true })
      // Legacy layouts do not label the slots. Verify the active step before uploading.
      if (
        await panel
          .getByText(/竖封面预览/)
          .first()
          .isVisible()
      )
        await click(panel.getByRole('button', { name: '设置横封面', exact: true }), '切换横封面')
      await wait(panel.getByText(/横封面预览/).first(), '横封面预览')
      if (d.cover) {
        // The first file input in the dialog belongs to the AI material library.
        const picker = panel
          .locator('[class*="upload-tips-"]')
          .filter({ hasText: '上传封面' })
          .locator('..')
        const css =
          'input[type=file][accept*="image" i]:not([class*="replace"]),input[type=file][accept*="jpg" i]:not([class*="replace"])'
        const scope = (await picker.count()) === 1 ? picker : panel
        const input = scope.locator(css)
        if ((await input.count()) !== 1) throw new StepError('无法唯一定位抖音本地封面上传控件，未提交')
        const preview = scope.locator('[class*="bg-"], img')
        const sources = () =>
          preview.evaluateAll((nodes) =>
            nodes.map((el) =>
              el.tagName === 'IMG' ? (el as HTMLImageElement).src : getComputedStyle(el).backgroundImage,
            ),
          )
        const before = await sources()
        await input.setInputFiles(files[1], { timeout: 15000 })
        const until = Date.now() + 30000
        while (
          !(await sources()).some(
            (src) => !before.includes(src) && /^(?:url\(["']?)?(?:data:image\/|https:|blob:)/.test(src),
          )
        ) {
          if (Date.now() >= until) throw new StepError('未取得本地横封面预览，未提交')
          await p.waitForTimeout(250)
        }
      }
      await click(panel.getByRole('button', { name: '设置竖封面', exact: true }), '同步视频帧至竖封面')
      await wait(panel.getByText(/竖封面预览/).first(), '竖封面预览')
      await click(panel.getByRole('button', { name: '完成', exact: true }), '确认横竖封面')
      await panel.waitFor({ state: 'hidden', timeout: 25000 })
      await slots.first().waitFor({ state: 'hidden', timeout: 15000 })
      if (d.cover) {
        const until = Date.now() + 30000
        while (
          !(await horizontal
            .locator('img')
            .evaluateAll((els) =>
              (els as HTMLImageElement[]).some(
                (img) =>
                  img.complete &&
                  img.naturalWidth > img.naturalHeight &&
                  img.naturalHeight > 0 &&
                  /^https:/.test(img.src),
              ),
            ))
        ) {
          if (Date.now() >= until) throw new StepError('抖音未确认横封面上传完成，未提交')
          await p.waitForTimeout(300)
        }
      }
    }
    await waitDouyinChecks(p)
    return button(p, /^发\s*布$/)
  },
  afterClick: (p) => confirmDialog(p, /^(确认发布|继续发布|确定发布)$/),
  success: /^\/creator-micro\/content\/publish-success/,
}
