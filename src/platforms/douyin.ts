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
  type Adapter,
} from './tools.ts'
import { withTags } from '../shared.ts'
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
    const choose = exact(p, /^(设置封面|选择封面)$/)
    if ((await choose.isVisible()) && !(await visible(p, '[class*="cover"] img[src]').isVisible())) {
      await click(choose, '封面面板')
      await click(await button(p, /^(完成|确定)$/), '使用平台推荐封面')
    }
    return button(p, /^发\s*布$/)
  },
  afterClick: (p) => confirmDialog(p, /^(确认发布|继续发布|确定发布)$/),
  success: /^\/creator-micro\/content\/publish-success/,
}
