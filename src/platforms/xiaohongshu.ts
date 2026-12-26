import {
  button,
  click,
  exact,
  fill,
  titleFields,
  upload,
  uploaded,
  photos,
  wait,
  visible,
  write,
  type Adapter,
} from './tools.ts'
import { withTags } from '../shared.ts'
export const xiaohongshu: Adapter = {
  url: 'https://creator.xiaohongshu.com/publish/publish?source=official',
  ready: '.creator-tab,input.upload-input[type=file], input[type=file][accept*="video"]',
  async prepare(p, d, files) {
    const video = d.kind === 'video'
    await click(exact(p, video ? '上传视频' : '上传图文'), '笔记类型')
    const format = video ? 'video' : 'image'
    await p
      .locator(
        'input[type=file][accept*="' +
          format +
          '"],input[type=file][accept*="' +
          (video ? 'mp4' : 'jpg') +
          '"]',
      )
      .first()
      .waitFor({ state: 'attached', timeout: 7000 })
      .catch(() => {})
    await upload(p, files, video ? 'video' : 'photo')
    if (video) await uploaded(p, /^(重新上传|上传成功|更换视频|替换视频|上传完成|修改封面|设置封面)$/)
    else
      await photos(
        p,
        '.img-preview img, .image-item img, .upload-item img, .image-preview img, .swiper-slide img, .preview-item img, .img-list img, .img-item img, .img-preview-area img, .image-container img',
        files.length,
      )
    await wait(visible(p, titleFields), '笔记标题', 90000)
    await fill(p, titleFields, d.title)
    await write(
      p,
      '.tiptap[contenteditable=true],.ql-editor[contenteditable=true], [contenteditable=true][data-placeholder*="正文"],.ProseMirror[contenteditable=true]',
      withTags(d),
    )
    return button(p, /^发\s*布$/)
  },
  success: /^\/publish\/(?:success|publish-success)/,
}
