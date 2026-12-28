import type { PlatformModule } from './definition.ts'
import { button, confirmDialog, titleFields } from './tools.ts'
import { fillArticle } from './article.ts'

const title = 'textarea.netease-textarea,' + titleFields
export const netease: PlatformModule = {
  name: '网易号',
  icon: 'netease.png',
  group: 'media',
  formats: {
    article: {
      titleMax: 64,
      style: '短标题点明事件主体和变化，正文按时间或因果顺序组织。',
      unmanaged: ['封面', '来源及声明'],
    },
  },
  url: 'https://mp.163.com/#/article-publish',
  ready: title,
  async prepare(p, d, files) {
    await fillArticle(
      p,
      d,
      title,
      '.public-DraftEditor-content[contenteditable=true],.DraftEditor-root [contenteditable=true],.ProseMirror[contenteditable=true]',
      p,
      files,
    )
    return button(p, /^(发\s*布|发布文章|立即发布)$/)
  },
  afterClick: (p) => confirmDialog(p, /^(确认发布|确定发布)$/),
}
