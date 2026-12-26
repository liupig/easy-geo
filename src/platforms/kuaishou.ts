import { button, upload, uploaded, write, type Adapter, confirmDialog, visible, click } from './tools.ts'
import { postText, type Draft } from '../shared.ts'
import type { Page } from 'playwright-core'

export async function finishKuaishou(p: Page, d: Draft) {
  // “重新上传” exists at 0%. Wait for the completed preview instead.
  await uploaded(p, /^(上传成功|上传完成|预览作品)$/)
  const skip = visible(p, '[role="alertdialog"] [data-action="skip"][aria-label="Skip"]')
  if (await skip.isVisible()) await click(skip, '关闭作品信息引导')
  await write(
    p,
    '#work-description-edit[contenteditable=true], [contenteditable=true][placeholder*="作品描述"], [contenteditable=true][data-placeholder], .editor [contenteditable=true], .ql-editor,textarea[placeholder*="描述"],textarea[placeholder*="介绍"]',
    postText(d),
  )
  // “发布作品” also occurs in the navigation.
  const publish = p.getByText('发布', { exact: true }).filter({ visible: true })
  if ((await publish.count()) === 1) return publish
  return button(p, /^(发布|发布作品|立即发布)$/)
}
export const kuaishou: Adapter = {
  url: 'https://cp.kuaishou.com/article/publish/video',
  ready:
    'input[type=file][accept*="video"],input[type=file][accept*="mp4"],.video-upload-wrapper input[type=file]',
  loginButton: /^立即登录$/,
  async prepare(p, d, files) {
    await upload(p, files, 'video')
    return finishKuaishou(p, d)
  },
  afterClick: (p) => confirmDialog(p, /^(确定发布|确认发布|立即发布)$/),
}
