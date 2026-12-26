import { button, fill, markdown, visible, write, type Adapter } from './tools.ts'
export const cnblogs: Adapter = {
  url: 'https://i.cnblogs.com/posts/edit',
  ready: '#post-title, input[formcontrolname=title], .editor-wrap, #Editor_Edit_txbTitle',
  async prepare(p, d) {
    await fill(
      p,
      '#post-title,input[formcontrolname=title],input[placeholder*="标题"],#Editor_Edit_txbTitle',
      d.title,
    )
    const frame = visible(p, 'iframe.tox-edit-area__iframe,iframe[id$="_ifr"]')
    if (await frame.isVisible()) {
      const f = await (await frame.elementHandle())!.contentFrame()
      if (!f) throw Error('editor')
      await write(f, 'body[contenteditable=true]', d.body)
    } else if (await visible(p, 'textarea[formcontrolname=body],#md-editor').isVisible()) {
      await write(p, 'textarea[formcontrolname=body],#md-editor', d.body)
    } else await markdown(p, d.body)
    return button(p, /^(发布|发布博文|发布随笔|发布文章)$/)
  },
}
