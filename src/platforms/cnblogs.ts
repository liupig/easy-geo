import { type PlatformModule } from './definition.ts'
import { button, fill, markdown, visible, wait } from './tools.ts'
import { fillArticle } from './article.ts'
import { requireEmpty, transfer } from '../workspace/article-media.ts'
export const cnblogs: PlatformModule = {
  name: '博客园',
  icon: 'cnblogs.ico',
  group: 'tech',
  formats: {
    article: {
      style: '标题以「实践笔记」开头。用技术记录的口吻交代环境、步骤、现象、结论，保留命令和代码。',
    },
  },
  url: 'https://i.cnblogs.com/posts/edit',
  ready: '#post-title, input[formcontrolname=title], .editor-wrap, #Editor_Edit_txbTitle',
  async prepare(p, d, files) {
    const heading =
      '#post-title,input[formcontrolname=title],input[placeholder*="标题"],#Editor_Edit_txbTitle'
    const frame = visible(p, 'iframe.tox-edit-area__iframe,iframe[id$="_ifr"]')
    if (await frame.isVisible()) {
      const f = await (await frame.elementHandle())!.contentFrame()
      if (!f) throw Error('editor')
      await fillArticle(p, d, heading, 'body[contenteditable=true]', f, files)
    } else if (await visible(p, 'textarea[formcontrolname=body],#md-editor').isVisible()) {
      await fillArticle(p, d, heading, 'textarea[formcontrolname=body],#md-editor', p, files)
    } else {
      const target = await wait(
        visible(p, '.CodeMirror,.cm-content,.bytemd-editor textarea,textarea#editor'),
        '博客园正文',
      )
      await requireEmpty(visible(p, heading), target)
      const body = await transfer(target, d.body, files)
      await fill(p, heading, d.title)
      await markdown(p, body)
    }
    return button(p, /^(发布|发布博文|发布随笔|发布文章)$/)
  },
}
