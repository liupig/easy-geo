import { transfer, requireEmpty } from '../workspace/article-media.ts'
import { type PlatformModule } from './definition.ts'
import type { Page } from 'playwright-core'
import { button, click, exact, fill, markdown, visible, wait, StepError } from './tools.ts'
// The editor still accepts files for accounts that cannot publish. The creator
// dashboard shows the binding requirement before the publish dialog appears.
export const juejinArticles = 'https://juejin.cn/creator/content/article/essays'
export async function checkJuejinPublishing(page: Page, timeout = 4500) {
  const prompt = page
    .getByText(/需要绑定手机号后才可.{0,12}发布内容/)
    .filter({ visible: true })
    .first()
  if (
    await prompt.waitFor({ state: 'visible', timeout }).then(
      () => true,
      () => false,
    )
  )
    throw new StepError('掘金要求先绑定手机号才能发布。请在掘金创作中心完成绑定，本次未提交。')
}
export const categories = ['后端', '前端', 'Android', 'iOS', '人工智能', '开发工具', '代码人生', '阅读']
export const juejin: PlatformModule = {
  name: '稀土掘金',
  icon: 'juejin.png',
  group: 'tech',
  formats: {
    article: {
      style:
        '以痛点或踩坑场景开头拟标题。用 Markdown 写给开发者，交代取舍、实现和可复现结果，使用已有技术标签。',
      tags: 'required',
      extra: [
        {
          key: 'summary',
          label: '文章摘要',
          type: 'longtext',
          owner: 'ai',
          max: 90,
          hint: '省略时使用平台摘要或正文开头',
        },
        {
          key: 'category',
          label: '文章分类',
          formLabel: '掘金分类',
          placeholder: '请选择分类',
          type: 'choice',
          owner: 'ai',
          required: true,
          choices: categories,
        },
      ],
    },
  },
  url: 'https://juejin.cn/editor/drafts/new?v=2',
  manageUrl: juejinArticles,
  ready: '.title-input,.bytemd-editor,.CodeMirror',
  async prepare(p, d, _files, beforePublish) {
    const heading = '.title-input,input[placeholder*="标题"]'
    const editor = await wait(
      visible(p, '.CodeMirror,.cm-content,.bytemd-editor textarea,textarea#editor'),
      'Markdown 编辑器',
    )
    await requireEmpty(visible(p, heading), editor)
    const body = await transfer(editor, d.body, _files)
    await fill(p, heading, d.title)
    await markdown(p, body)
    const first = await button(p, /^发\s*布$/)
    beforePublish()
    await click(first, '打开发布设置')
    await click(exact(p, d.category), '文章分类')
    for (const tag of d.tags) {
      const search = visible(
        p,
        'input[placeholder*="标签"],.tag-input input,.byte-select__input,.tag-select input,.tag-input',
      )
      if (!(await search.isVisible()))
        await click(
          visible(p, '.tag-input,.tag-select,.tag-list .byte-select,[class*=tagInput]'),
          '标签选择',
        )
      const field = await wait(search, '标签搜索')
      await field.fill(tag)
      const option = p
        .locator(
          '.tag-list,.tag-select,.byte-select-option,.tag-dropdown,.suggestion-list,.byte-select-dropdown,.options-list,.tag-item',
        )
        .getByText(tag, { exact: true })
        .filter({ visible: true })
        .first()
      await click(option, '掘金标签「' + tag + '」')
    }
    const summary = visible(
      p,
      'textarea[placeholder*="摘要"],textarea.abstract-textarea,.summary textarea',
    )
    if (d.summary)
      await fill(
        p,
        'textarea[placeholder*="摘要"],textarea.abstract-textarea,.summary textarea',
        d.summary,
        '掘金摘要',
      )
    else if ((await summary.isVisible()) && !(await summary.inputValue()).trim())
      await summary.fill(Array.from(d.body).slice(0, 90).join(''))
    return button(p, /^(确定并发布|确认并发布|确认发布|确定发布)$/)
  },
  success: /^\/editor\/published/,
}
