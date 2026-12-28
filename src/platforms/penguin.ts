import type { PlatformModule } from './definition.ts'
import { button, confirmDialog, titleFields } from './tools.ts'
import { fillArticle } from './article.ts'

const title = '.omui-articletitle__title1 .omui-inputautogrowing__inner,' + titleFields
export const penguin: PlatformModule = {
  name: '企鹅号',
  icon: 'penguin.png',
  group: 'media',
  formats: {
    article: {
      titleMax: 64,
      style: '围绕一个明确主题写资讯，开头给出关键信息，保留可核实的来源。',
      unmanaged: ['封面图', '分类和自主声明'],
    },
  },
  url: 'https://om.qq.com/main/creation/article',
  ready: title,
  async prepare(p, d, files) {
    await fillArticle(
      p,
      d,
      title,
      '.ProseMirror[contenteditable=true],.omui-editor [contenteditable=true]',
      p,
      files,
    )
    return button(p, /^(发\s*布|发布文章|立即发布|提交发布)$/)
  },
  afterClick: (p) => confirmDialog(p, /^(确认发布|确定发布)$/),
}
