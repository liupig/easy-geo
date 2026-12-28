import { articlePreview } from '../workspace/format.ts'
import { transfer, requireEmpty } from '../workspace/article-media.ts'
import { type PlatformModule, declarationDefaults } from './definition.ts'
import { button, click, exact, fill, StepError, visible, wait } from './tools.ts'
import type { Locator, Page } from 'playwright-core'
const editor =
  '.editor__inner [contenteditable=true], .editor [contenteditable=true], .cledit-section[contenteditable=true],.editor__inner[contenteditable=true]'
const heading =
  '.article-bar__title input,input.article-bar__title-input,input.article-bar__title--input,input[placeholder*="标题"]'
const summaryField = 'textarea[placeholder*="摘要"],.modal textarea[placeholder*="默认提取正文"]'
const statements = [
  declarationDefaults.csdnDeclaration,
  '部分内容由AI辅助生成',
  '内容来源网络，进行整合/再创作',
  '个人观点，仅供参考',
] as const

async function configureArticle(p: Page, panel: Locator, statement: string) {
  if (!statements.some((value) => value === statement)) throw new StepError('CSDN 创作声明无效')
  const radio = panel.locator('input[type=radio][value="original"]').first()
  const original = panel.locator('label[for=original]').filter({ visible: true }).first()
  await wait(original, 'CSDN 文章类型「原创」')
  if (!(await radio.count())) throw new StepError('未找到 CSDN 原创选项，已停止提交')
  if (!(await radio.isChecked())) await click(original, '选择 CSDN 原创文章')
  const field = panel
    .locator('.creation-statement-select input, .creation-statement-row input[placeholder="无声明"]')
    .filter({ visible: true })
    .first()
  await wait(field, 'CSDN 创作声明')
  if ((await field.inputValue()) !== statement) {
    await click(field, '打开 CSDN 创作声明')
    const option = p
      .locator('.el-select-dropdown__item')
      .filter({ visible: true })
      .getByText(statement, { exact: true })
    const item = p
      .locator('.el-select-dropdown__item')
      .filter({ visible: true })
      .and(p.getByText(statement, { exact: true }))
    await click(option.or(item).first(), '选择 CSDN 创作声明「' + statement + '」')
  }
  if (!(await radio.isChecked()) || (await field.inputValue()) !== statement)
    throw new StepError('CSDN 文章类型或创作声明与稿件不一致，已停止提交')
}

async function waitForBlank(target: Locator) {
  for (let attempt = 0; attempt < 20; attempt++) {
    if (
      !(await target.textContent())?.replace(/[\s\u200b]/g, '') &&
      !(await target.locator('img').count())
    )
      return
    await target.page().waitForTimeout(100)
  }
  throw new StepError('CSDN 示例内容未清空，已停止上传插图')
}

async function checkNewArticle(p: Page, target: Locator) {
  const display = visible(p, '.article-bar__title-display')
  if (await display.isVisible()) await click(display, '展开文章标题')
  const title = await wait(visible(p, heading), '文章标题')
  // The new editor preloads a complete welcome article. Require the exact
  // unedited sample, never just its first line, before replacing it.
  if (p.url() === 'https://editor.csdn.net/md/' && (await title.inputValue()) === '【无标题】') {
    const text = (await target.textContent()) ?? ''
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
    if (
      Buffer.from(digest).toString('hex') ===
      '135e1417b75b60c777b4996d05326e1c91518cafed4bd5e067b3788836ade5f4'
    ) {
      const extra = await target
        .locator('img,video,iframe')
        .evaluateAll(
          (nodes, sample) =>
            nodes.some(
              (node) => node.tagName !== 'IMG' || !sample.includes((node as HTMLImageElement).src),
            ),
          text,
        )
      if (extra) throw new StepError('CSDN 编辑器已有媒体，已停止')
      return true
    }
    if (!text.trim() && !(await target.locator('img,video,iframe').count())) return
  }
  await requireEmpty(title, target)
}
// CSDN's CLEdit interprets a single multiline insert as one line. A plain
// text comparison without newlines misses lost headings and code blocks.
export async function writeCsdnMarkdown(target: Locator, body: string) {
  const canonical = (value: string) => value.replace(/\r\n?/g, '\n').replace(/\n+$/, '')
  const expected = canonical(body)
  const page = target.page()
  await target.click()
  await target.press('ControlOrMeta+a')
  if (await target.locator('.cledit-section').count()) {
    // CLEdit indents the next line on Enter and can consume blank lines.
    // Its plain-text paste handler imports the complete Markdown document.
    await target.press('Backspace')
    await waitForBlank(target)
    await target.evaluate((el, source) => {
      const data = new DataTransfer()
      data.setData('text/plain', source)
      el.dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
      )
    }, expected)
  } else {
    for (const [i, line] of expected.split('\n').entries()) {
      if (i) await page.keyboard.press('Enter')
      if (line) await page.keyboard.insertText(line)
    }
  }
  await page.waitForTimeout(450)
  const actual = await target.evaluate((el) => {
    const text = el.textContent || ''
    return el.querySelector('.cledit-section') ? [text] : [text, (el as HTMLElement).innerText]
  })
  if (!actual.some((v) => canonical(v) === expected))
    throw new StepError('CSDN 正文或换行与原稿不符，已停止提交')
  const sources = articlePreview(expected).images.map((i) => i.src)
  const preview = page.locator('.preview__inner-2.markdown_views').first()
  if (!sources.length || !(await preview.isVisible())) return
  for (let i = 0; i < 40; i++) {
    const ok = await preview.evaluate((el, urls) => {
      const imgs = Array.from(el.querySelectorAll('img'))
      return (
        imgs.length === urls.length &&
        imgs.every((img, idx) => img.complete && img.naturalWidth > 0 && img.src === urls[idx])
      )
    }, sources)
    if (ok) return
    await page.waitForTimeout(250)
  }
  throw new StepError('CSDN 预览未按原稿顺序加载全部插图，已停止提交')
}

export const csdn: PlatformModule = {
  name: 'CSDN',
  icon: 'csdn.ico',
  group: 'tech',
  formats: {
    article: {
      style: '标题以技术关键词开头，写清具体任务。正文用 Markdown 交代方法和验证步骤，保留原始代码。',
      tags: 'required',
      extra: [
        {
          key: 'summary',
          label: '文章摘要',
          type: 'longtext',
          owner: 'ai',
          max: 120,
          hint: '省略时使用平台摘要或正文开头',
        },
        {
          key: 'original',
          label: '文章类型「原创」',
          formLabel: 'CSDN 文章类型 · 原创',
          type: 'boolean',
          owner: 'user',
          required: true,
          defaultValue: declarationDefaults.original,
          hint: '默认勾选原创，显式设置 false 时不提交。',
        },
        {
          key: 'csdnDeclaration',
          label: '创作声明',
          formLabel: 'CSDN 创作声明',
          type: 'choice',
          owner: 'user',
          required: true,
          defaultValue: declarationDefaults.csdnDeclaration,
          choices: statements,
          hint: '默认无声明。单篇可用顶层 csdnDeclaration 覆盖。',
        },
      ],
    },
  },
  url: 'https://editor.csdn.net/md/',
  ready: '.article-bar__title input,input.article-bar__title-input,.editor__inner[contenteditable=true]',
  async prepare(p, d, _files, beforePublish) {
    const target = await wait(visible(p, editor), '正文编辑器')
    const welcome = await checkNewArticle(p, target)
    await fill(p, heading, d.title)
    if (welcome && _files.length) {
      // Don't mistake an example URL in the tutorial for a new paste result.
      await target.click()
      await target.press('ControlOrMeta+a')
      await target.press('Backspace')
      await waitForBlank(target)
    }
    const body = await transfer(target, d.body, _files)
    await writeCsdnMarkdown(target, body)
    const first = await button(p, /^发布文章$/)
    beforePublish()
    await click(first, '打开发布设置')
    const panel = await wait(
      visible(
        p,
        '.modal, .el-dialog, .publish-dialog, .modal__inner, .modal__content, [class*="publish-modal"]',
      ),
      '文章发布设置',
    )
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
    const modal = visible(p, '.modal__publish-article')
    if (await modal.isVisible()) {
      // The selection header includes a count and one child span per chosen tag.
      const selected = modal.locator('.mark_selection_title_el_tag')
      for (const tag of d.tags) {
        await wait(
          selected.getByText(tag, { exact: true }).first(),
          'CSDN 已选标签「' + tag + '」',
          3500,
        )
      }
    }
    await exact(p, '文章标签')
      .click({ timeout: 1500 })
      .catch(() => {})
    const summary = visible(p, summaryField)
    if (d.summary) await fill(p, summaryField, d.summary, 'CSDN 摘要')
    else if ((await summary.isVisible()) && !(await summary.inputValue()).trim())
      await summary.fill(Array.from(d.body).slice(0, 120).join(''))
    if (!d.original) throw new StepError('CSDN 尚未确认本人原创，已停止提交')
    await configureArticle(
      p,
      (await modal.isVisible()) ? modal : panel,
      d.csdnDeclaration || declarationDefaults.csdnDeclaration,
    )
    if (await modal.isVisible()) {
      const backup = modal
        .locator('label')
        .filter({ hasText: '同时备份到GitCode' })
        .locator('input[type=checkbox]')
      if ((await backup.count()) && (await backup.first().isChecked()))
        throw new StepError('CSDN 已勾选跨站备份，已停止提交')
      return wait(modal.getByRole('button', { name: '发布文章', exact: true }), '确认发布')
    }
    return button(p, /^(发布文章|确认发布|确定发布)$/)
  },
  success: /^\/md\/.*success/,
}
