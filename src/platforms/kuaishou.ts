import { button, upload, uploaded, write, type Adapter, confirmDialog } from './tools.ts'
import { postText } from '../shared.ts'
export const kuaishou: Adapter = {
  url: 'https://cp.kuaishou.com/article/publish/video',
  ready:
    'input[type=file][accept*="video"],input[type=file][accept*="mp4"],.video-upload-wrapper input[type=file]',
  loginButton: /^立即登录$/,
  async prepare(p, d, files) {
    await upload(p, files, 'video')
    await uploaded(p, /^(上传成功|上传完成|重新上传|更换视频|替换视频|编辑封面)$/)
    await write(
      p,
      '[contenteditable=true][data-placeholder], .editor [contenteditable=true], .ql-editor,textarea[placeholder*="描述"],textarea[placeholder*="介绍"]',
      postText(d),
    )
    return button(p, /^(发布|发布作品|立即发布)$/)
  },
  afterClick: (p) => confirmDialog(p, /^(确定发布|确认发布|立即发布)$/),
}
