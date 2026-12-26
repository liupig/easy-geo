import {
  button,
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
  type Adapter,
} from './tools.ts'
import { withTags } from '../shared.ts'
import { waitDouyinChecks } from './videoChecks.ts'

export const douyin: Adapter = {
  url: 'https://creator.douyin.com/creator-micro/content/upload',
  ready: 'input[type=file][accept*="video"],input[type=file][accept*="mp4"], [class*="upload-btn"]',
  async prepare(p, d, files) {
    await upload(p, files, 'video')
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
    if ((await slots.count()) === 2) {
      await click(slots.first(), '打开横封面')
      const panel = p.getByRole('dialog').filter({ hasText: '设置横封面' })
      await wait(panel.getByText(/横封面预览/).first(), '横封面预览')
      await click(panel.getByRole('button', { name: '设置竖封面', exact: true }), '同步视频帧至竖封面')
      await wait(panel.getByText(/竖封面预览/).first(), '竖封面预览')
      await click(panel.getByRole('button', { name: '完成', exact: true }), '确认横竖封面')
      await panel.waitFor({ state: 'hidden', timeout: 25000 })
      await slots.first().waitFor({ state: 'hidden', timeout: 15000 })
    }
    await waitDouyinChecks(p)
    return button(p, /^发\s*布$/)
  },
  afterClick: (p) => confirmDialog(p, /^(确认发布|继续发布|确定发布)$/),
  success: /^\/creator-micro\/content\/publish-success/,
}
