import { button, click, exact, fill, markdown, visible, wait, type Adapter } from './tools.ts'
export const juejin: Adapter = {
  url: 'https://juejin.cn/editor/drafts/new?v=2',
  ready: '.title-input,.bytemd-editor,.CodeMirror',
  async prepare(p, d, _files, beforePublish) {
    await fill(p, '.title-input,input[placeholder*="标题"]', d.title)
    await markdown(p, d.body)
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
