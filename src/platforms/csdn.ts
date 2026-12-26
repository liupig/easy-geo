import { button, click, exact, fill, visible, wait, write, type Adapter } from './tools.ts'
const editor =
  '.editor__inner [contenteditable=true], .editor [contenteditable=true], .cledit-section[contenteditable=true],.editor__inner[contenteditable=true]'
export const csdn: Adapter = {
  url: 'https://editor.csdn.net/md/',
  ready: '.article-bar__title input,input.article-bar__title-input,.editor__inner[contenteditable=true]',
  async prepare(p, d, _files, beforePublish) {
    await fill(
      p,
      '.article-bar__title input,input.article-bar__title-input,input[placeholder*="标题"]',
      d.title,
    )
    await write(p, editor, d.body)
    const first = await button(p, /^发布文章$/)
    beforePublish()
    await click(first, '打开发布设置')
    await wait(
      visible(
        p,
        '.modal, .el-dialog, .publish-dialog, .modal__inner, .modal__content, [class*="publish-modal"]',
      ),
      '文章发布设置',
    )
    if (d.original && (await exact(p, '原创').isVisible())) await click(exact(p, '原创'), '原创声明')
    const add = exact(p, /^\+?\s*添加文章标签$/)
    if (await add.isVisible()) await click(add, '添加标签')
    for (const tag of d.tags) {
      const input = await wait(
        visible(p, 'input[placeholder*="标签"],input[placeholder*="搜索关键词"]'),
        '标签搜索框',
      )
      await input.fill(tag)
      const option = p
        .locator(
          '.tag-list,.mark-selection,.tag__list,.tag-box,.el-autocomplete-suggestion,.tag-panel,.tag-selection',
        )
        .getByText(tag, { exact: true })
        .filter({ visible: true })
        .first()
      if (
        await option.waitFor({ timeout: 2000 }).then(
          () => true,
          () => false,
        )
      )
        await option.click()
      else await input.press('Enter')
    }
    await exact(p, '文章标签')
      .first()
      .click({ timeout: 1500 })
      .catch(() => {})
    const summary = visible(p, 'textarea[placeholder*="摘要"]')
    if (d.summary) await fill(p, 'textarea[placeholder*="摘要"]', d.summary, 'CSDN 摘要')
    else if ((await summary.isVisible()) && !(await summary.inputValue()).trim())
      await summary.fill(Array.from(d.body).slice(0, 120).join(''))
    return button(p, /^(发布文章|确认发布|确定发布)$/)
  },
  success: /^\/md\/.*success/,
}
