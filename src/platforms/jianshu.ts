import type { PlatformModule } from './definition.ts'
import { button, click, confirmDialog, exact, titleFields } from './tools.ts'
import { fillArticle } from './article.ts'

export const jianshu: PlatformModule = {
  name: '简书',
  icon: 'jianshu.png',
  group: 'community',
  formats: {
    article: {
      style: '以随笔或经验分享的方式展开，保持段落简洁，使用纯文本或按账号编辑器提供 Markdown。',
      unmanaged: ['文集选择', '专题投稿'],
    },
  },
  url: 'https://www.jianshu.com/writer',
  ready: ':text-is("新建文章"),:text-is("新建一篇文章"),.new-note',
  async prepare(p, d, files) {
    // The writer defaults to the last opened note. Never type into that note.
    await click(exact(p, /^(新建文章|新建一篇文章)$/), '新建简书文章')
    await fillArticle(
      p,
      d,
      'input._24i7u,input[class*="title"],' + titleFields,
      'textarea#arthur-editor,textarea._3swFR,.kalamu-area[contenteditable=true],.kalamu-area [contenteditable=true]',
      p,
      files,
    )
    return button(p, /^(发\s*布|发布文章|发布到简书)$/)
  },
  afterClick: (p) => confirmDialog(p, /^(确认发布|发布文章|发布到简书)$/),
}
