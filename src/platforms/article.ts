import { transfer, writeRich, writePositioned } from '../workspace/article-media.ts'
import type { Page } from 'playwright-core'
import type { Draft } from '../catalog.ts'
import { click, type Editor, StepError, visible, wait, write } from './tools.ts'

export async function articleCheckbox(p: Page, name: string, checked: boolean) {
  const label = p
    .locator('label')
    .filter({ hasText: new RegExp('^\\s*' + name + '\\s*$'), visible: true })
  const input = label.locator('input[type=checkbox]')
  if (!checked && !(await label.count())) return
  if ((await input.count()) !== 1) throw new StepError('无法确认「' + name + '」选项')
  if ((await input.isChecked()) !== checked) await click(label, name)
  // Controlled checkboxes can be remounted while a cover is autosaving.
  try {
    await input.and(p.locator(checked ? ':checked' : ':not(:checked)')).waitFor({
      state: 'attached',
      timeout: 4000,
    })
  } catch {
    throw new StepError('「' + name + '」设置未生效')
  }
}

// Resolve both fields before changing either. Some sites reopen the previous draft.
export async function fillArticle(
  page: Page,
  d: Draft,
  title: string,
  body: string,
  editor: Editor = page,
  files?: string[],
  insertPicture?: (path: string) => Promise<void>,
) {
  const heading = await wait(visible(page, title), '文章标题')
  const text = await wait(visible(editor, body), '文章正文')
  const read = (node: HTMLElement | SVGElement) =>
    node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement
      ? node.value
      : (node.textContent ?? '')
  const existingTitle = (await heading.evaluate(read)).trim()
  const existingBody = (await text.evaluate(read)).replace(/[\s\u200b]/g, '')
  if (
    (existingTitle && !/^(无标题文章|无标题|未命名文章)$/.test(existingTitle)) ||
    (existingBody && !/^(从这里开始写正文|请输入正文|请输入正文内容)$/.test(existingBody)) ||
    (await text.locator('img,video,iframe').count())
  )
    throw new StepError('编辑器已有内容，已停止以免覆盖原稿，请在平台新建空白文章')
  const textarea = await text.evaluate((el) => el.matches('textarea'))
  const rich = d.platforms[0] === 'wechat'
  await write(page, title, d.title)
  if (files?.length && !rich && !textarea)
    await writePositioned(text, d.body, files, undefined, insertPicture)
  else {
    const value = files?.length ? await transfer(text, d.body, files) : d.body
    if (rich && (files?.length || /(^|\n)(#{1,6} |```|[-*] |\|)|\*\*|!\[/.test(value)))
      await writeRich(text, value)
    else await write(editor, body, value, d.platforms[0] === 'baijiahao' && editor !== page)
  }
  if ((await heading.evaluate(read)).trim() !== d.title.trim())
    throw new StepError('标题复查失败，已停止提交')
}
