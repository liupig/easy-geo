import { button, click, exact, fill, titleFields, write, type Adapter } from './tools.ts'
export const toutiao: Adapter = {
  url: 'https://mp.toutiao.com/profile_v4/graphic/publish',
  ready: '.ProseMirror[contenteditable=true], .title-container textarea, .tui-editor',
  async prepare(p, d) {
    await fill(p, titleFields + ',.title-container textarea', d.title)
    await write(
      p,
      '.ProseMirror[contenteditable=true],.syl-editor[contenteditable=true],.tui-editor [contenteditable=true]',
      d.body,
    )
    if (await exact(p, /^(无封面|无图)$/).isVisible())
      await click(exact(p, /^(无封面|无图)$/), '无封面选项')
    await click(await button(p, /^预览并发布$/), '打开发布预览')
    return button(p, /^(确认发布|确定发布|发布)$/)
  },
}
