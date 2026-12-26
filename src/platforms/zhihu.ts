import { button, click, fill, titleFields, write, visible, type Adapter } from './tools.ts'
export const zhihu: Adapter = {
  url: 'https://zhuanlan.zhihu.com/write',
  ready: '.WriteIndex-titleInput, .PostEditor, .public-DraftEditor-content[contenteditable=true]',
  async prepare(p, d, _files, beforePublish) {
    await fill(p, titleFields, d.title)
    await write(
      p,
      '.public-DraftEditor-content[contenteditable=true],.RichText[contenteditable=true],.ProseMirror[contenteditable=true]',
      d.body,
    )
    const first = await button(p, /^发\s*布$/)
    beforePublish()
    await click(first, '打开文章发布设置')
    const panel = visible(
      p,
      '.PublishPanel,.PublishPanel-wrapper,.PostPublishPanel,[role=dialog],.Popover-content',
    )
    const final = panel.getByRole('button', { name: /^(发布|确认发布|发布文章|确定发布)$/ }).last()
    return final
  },
}
