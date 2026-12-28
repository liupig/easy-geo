import { type PlatformModule } from './definition.ts'
import type { Page } from 'playwright-core'
import { button, click, sleep, StepError, titleFields, visible } from './tools.ts'
import { fillArticle } from './article.ts'
import { articleLists } from './articleEvidence.ts'
import { articlePreview } from '../workspace/format.ts'

const richBody =
  '.public-DraftEditor-content[contenteditable=true],.RichText[contenteditable=true],.ProseMirror[contenteditable=true]'
const editPath = /^https:\/\/zhuanlan\.zhihu\.com\/p\/\d+\/edit(?:[?#].*)?$/

// An upload may be visible in Draft.js before Zhihu saves the following paragraphs.
// Read the server copy without the editor's local backup before the first publish click.
export async function zhihuDraftMatches(page: Page, title: string, body: string) {
  const field = visible(page, titleFields)
  const editor = visible(page, richBody)
  if (!(await field.isVisible()) || !(await editor.isVisible())) return false
  if ((await field.inputValue()).trim() !== title.trim()) return false
  const { parts } = articlePreview(body)
  const chunks = await editor.evaluate((el) => {
    const chunks = ['']
    const tree = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
    let n: Node | null
    while ((n = tree.nextNode())) {
      if (n.parentElement?.closest('script,style,button,figcaption')) continue
      if (n instanceof HTMLImageElement) {
        const url = new URL(n.currentSrc || n.src, document.baseURI)
        if (
          url.protocol !== 'https:' ||
          !/\.(zhimg|zhihu)\.com$/.test(url.hostname) ||
          !n.complete ||
          !n.naturalWidth
        )
          return null
        chunks.push('')
      } else if (n.nodeType === Node.TEXT_NODE) chunks[chunks.length - 1] += n.textContent || ''
    }
    return chunks
  })
  const plain = (s: string) => s.normalize('NFKC').replace(/[\s\u200b\ufeff]/g, '')
  return (
    !!chunks && chunks.length === parts.length && parts.every((v, i) => plain(v) === plain(chunks[i]))
  )
}

async function waitForZhihuDraft(p: Page, title: string, body: string) {
  const fail = () =>
    new StepError('知乎云端草稿未能完整回读标题、正文和全部插图，已停止发布，请检查原草稿')
  await p.waitForURL(editPath, { timeout: 15000, waitUntil: 'domcontentloaded' }).catch(() => {})
  const url = p.url()
  const browser = p.context().browser()
  if (!editPath.test(url) || !browser) throw fail()
  for (const delay of [3500, 4500, 6500]) {
    await sleep(delay)
    if (p.url() !== url) throw fail()
    const ctx = await browser.newContext({
      storageState: { cookies: await p.context().cookies(url), origins: [] },
      acceptDownloads: false,
      locale: 'zh-CN',
    })
    try {
      const copy = await ctx.newPage()
      const response = await copy.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 })
      if (!response?.ok() || copy.url() !== url) continue
      await visible(copy, richBody).waitFor({ timeout: 7500 })
      for (let i = 0; i < 10; i++) {
        if (p.url() !== url || copy.url() !== url) break
        if (await zhihuDraftMatches(copy, title, body)) return
        await sleep(350)
      }
    } catch {
      // A transient navigation or a slow editor is not evidence of a complete draft.
    } finally {
      await ctx.close().catch(() => {})
    }
  }
  throw fail()
}
export const zhihu: PlatformModule = {
  name: '知乎',
  icon: 'zhihu.png',
  group: 'community',
  formats: {
    article: {
      style: '标题用「为什么」或「如何」开头的问句，用纯文本展开依据和局限，不编造案例或引用。',
    },
  },
  url: 'https://zhuanlan.zhihu.com/write',
  manageUrl: articleLists.zhihu,
  ready: '.WriteIndex-titleInput, .PostEditor, .public-DraftEditor-content[contenteditable=true]',
  async prepare(p, d, _files, beforePublish) {
    await fillArticle(p, d, titleFields, richBody, p, _files)
    if (_files.length && (editPath.test(p.url()) || (await p.locator('.DraftEditor-root').count())))
      await waitForZhihuDraft(p, d.title, d.body)
    const first = await button(p, /^发\s*布$/)
    beforePublish()
    await click(first, '打开文章发布设置')
    const panel = p
      .locator('.PublishPanel,.PublishPanel-wrapper,.PostPublishPanel,[role=dialog],.Popover-content')
      .filter({ visible: true })
    const final = panel
      .getByRole('button', { name: /^(发布|确认发布|发布文章|确定发布)$/ })
      .filter({ visible: true })
      .last()
    return final
  },
}
