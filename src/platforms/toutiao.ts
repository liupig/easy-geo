import { type PlatformModule } from './definition.ts'
import { button, click, exact, titleFields } from './tools.ts'
import { fillArticle } from './article.ts'
import { articleLists } from './articleEvidence.ts'
export const toutiao: PlatformModule = {
  name: '今日头条',
  icon: 'toutiao.png',
  group: 'media',
  formats: {
    article: { style: '标题用白话说清影响或结果。正文写清背景和关键细节，用纯文本短段落，避免夸张。' },
  },
  url: 'https://mp.toutiao.com/profile_v4/graphic/publish',
  manageUrl: articleLists.toutiao,
  ready: '.ProseMirror[contenteditable=true], .title-container textarea, .tui-editor',
  async prepare(p, d, files) {
    await fillArticle(
      p,
      d,
      titleFields + ',.title-container textarea',
      '.ProseMirror[contenteditable=true],.syl-editor[contenteditable=true],.tui-editor [contenteditable=true]',
      p,
      files,
    )
    if (await exact(p, /^(无封面|无图)$/).isVisible())
      await click(exact(p, /^(无封面|无图)$/), '无封面选项')
    await click(await button(p, /^预览并发布$/), '打开发布预览')
    return button(p, /^(确认发布|确定发布|发布)$/)
  },
}
