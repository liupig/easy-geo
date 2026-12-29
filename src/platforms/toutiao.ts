import { type PlatformModule } from './definition.ts'
import { button, click, exact, StepError, titleFields } from './tools.ts'
import { toutiaoTitleLength, toutiaoTitleHint } from './toutiaoTitle.ts'
import { articleCheckbox, fillArticle } from './article.ts'
import { articleLists } from './articleEvidence.ts'
export const toutiao: PlatformModule = {
  name: '今日头条',
  icon: 'toutiao.png',
  group: 'media',
  formats: {
    article: {
      titleMin: 2,
      titleMax: 30,
      extra: [
        {
          key: 'articleAi',
          label: 'AI 创作声明',
          type: 'choice',
          owner: 'setting',
          choices: ['引用AI'],
        },
      ],
      style: '标题用白话说清影响或结果。正文写清背景和关键细节，用纯文本短段落，避免夸张。',
    },
  },
  url: 'https://mp.toutiao.com/profile_v4/graphic/publish',
  manageUrl: articleLists.toutiao,
  ready: '.ProseMirror[contenteditable=true], .title-container textarea, .tui-editor',
  async prepare(p, d, files) {
    const length = toutiaoTitleLength(d.title)
    if (length < 2 || length > 30)
      throw new StepError(`今日头条标题计为 ${length} 字，要求 ${toutiaoTitleHint}`)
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
    if (d.articleAi === '引用AI') await articleCheckbox(p, '引用AI', true)
    // Toutiao may opt the author into exclusivity asynchronously after a long paste.
    const first = p
      .locator('label')
      .filter({ hasText: /^\s*头条首发\s*$/ })
      .locator('input[type=checkbox]')
    if (await first.count()) {
      await first
        .and(p.locator(':checked'))
        .waitFor({ state: 'attached', timeout: 1800 })
        .catch(() => {})
      await articleCheckbox(p, '头条首发', false)
    }
    await click(await button(p, /^预览并发布$/, '头条「预览并发布」按钮'), '打开发布预览')
    const submit = await button(p, /^(确认发布|确定发布|发布)$/, '头条预览页的发布确认按钮')
    if (await first.and(p.locator(':checked')).count())
      throw new StepError('头条首发仍处于勾选状态，已停止跨平台投稿')
    return submit
  },
}
