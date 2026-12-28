import type { PlatformModule } from './definition.ts'
import { button, confirmDialog, titleFields } from './tools.ts'
import { fillArticle } from './article.ts'

const title =
  titleFields +
  ',.article-title input,.title-input textarea,[data-placeholder*="标题"][contenteditable=true]'
export const sohu: PlatformModule = {
  name: '搜狐号',
  icon: 'sohu.png',
  group: 'media',
  formats: {
    article: {
      titleMax: 64,
      style: '先交代新闻事实和来源，再解释背景，标题避免夸张。',
      unmanaged: ['封面', '分类与声明'],
    },
  },
  url: 'https://mp.sohu.com/mpfe/v4/contentManagement/news/addarticle?contentStatus=1',
  loginButton: /^登\s*录$/,
  loginGate: ':text-is("登录")',
  ready: title,
  async prepare(p, d, files) {
    await fillArticle(
      p,
      d,
      title,
      '.ql-editor[contenteditable=true],.ProseMirror[contenteditable=true]:not([data-placeholder*="标题"]),.public-DraftEditor-content[contenteditable=true],.editor-content [contenteditable=true],.w-e-text[contenteditable=true]',
      p,
      files,
    )
    return button(p, /^(发\s*布|发布文章|立即发布)$/)
  },
  afterClick: (p) => confirmDialog(p, /^(确认发布|确定发布)$/),
}
