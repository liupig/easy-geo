import { button, click, exact, upload, write, photos, type Adapter } from './tools.ts'
import { postText } from '../shared.ts'
const editor =
  'textarea[placeholder*="新鲜事"],textarea[class*="Form_input"],.woo-box-flex textarea[placeholder*="分享"]'
export const weibo: Adapter = {
  url: 'https://weibo.com/',
  ready: editor,
  loginButton: /^登\s*录(?:\/注册)?$/,
  async prepare(p, d, files) {
    await write(p, editor, postText(d))
    if (files.length) {
      if (!(await p.locator('input[type=file][accept*="image"]').count()))
        await click(exact(p, '图片'), '图片上传')
      await upload(p, files, 'photo')
      await photos(
        p,
        '[class*="picture"] img,[class*="upload"] img,[class*="picList"] img',
        files.length,
      )
    }
    return button(p, /^发\s*送$/)
  },
}
