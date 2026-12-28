import { readFile } from 'node:fs/promises'
import type { Locator } from 'playwright-core'
import { articlePreview, inlineIds, replaceImages, richArticle } from './format.ts'
import { StepError, sleep } from '../platforms/tools.ts'

async function read(editor: Locator) {
  return editor.evaluate((el) => {
    const cm = (el as HTMLElement & { CodeMirror?: { getValue: () => string } }).CodeMirror
    return (
      cm?.getValue() ??
      (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement
        ? el.value
        : (el.textContent ?? ''))
    )
  })
}
export async function requireEmpty(title: Locator, editor: Locator) {
  if (
    (await read(title)).trim() ||
    (await read(editor)).replace(/[\s\u200b]/g, '') ||
    (await editor.locator('img,iframe,video').count())
  )
    throw new StepError('编辑器已有内容，请新建空白文章')
}
async function pasteImage(editor: Locator, path: string) {
  const data = await readFile(path, 'base64')
  await editor.evaluate(
    (el, args) => {
      const binary = atob(args.data),
        bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0)),
        clip = new DataTransfer()
      clip.items.add(
        new File([bytes], args.png ? 'image.png' : 'image.jpg', {
          type: args.png ? 'image/png' : 'image/jpeg',
        }),
      )
      const receiver = el.querySelector('textarea') ?? el
      receiver.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: clip, bubbles: true, cancelable: true }),
      )
    },
    { data, png: path.endsWith('.png') },
  )
}
export async function transfer(editor: Locator, body: string, files: string[]) {
  const ids = inlineIds(body),
    links = new Map<string, string>()
  if (!ids.length) return body
  if (files.length !== ids.length) throw new StepError('插图和文件数量不匹配')
  const used = new Set<string>()
  for (const [i, id] of ids.entries()) {
    await editor.click()
    await editor.press('ControlOrMeta+End')
    await pasteImage(editor, files[i])
    let link: string | undefined
    for (let n = 0; n < 80; n++) {
      await sleep(250)
      const urls = await editor
        .locator('img')
        .evaluateAll((nodes) => nodes.map((el) => (el as HTMLImageElement).src))
      urls.push(...articlePreview(await read(editor)).images.map((v) => v.src))
      link = urls.find((url) => /^https:\/\/[^\s"<>]+$/.test(url) && !used.has(url))
      if (link) break
    }
    if (!link)
      throw new StepError('未取得第 ' + (i + 1) + ' 张插图的站内地址，已停止提交，请检查平台草稿')
    used.add(link)
    links.set('media:' + id, link.replaceAll('(', '%28').replaceAll(')', '%29'))
  }
  try {
    return replaceImages(body, links)
  } catch {
    throw new StepError('无法复核所有图片位置，请检查文章格式')
  }
}
export async function writeRich(editor: Locator, body: string) {
  const html = richArticle(body)
  await editor.click()
  await editor.press('ControlOrMeta+a')
  const ok = await editor.evaluate((el, value) => {
    const tpl = document.createElement('template')
    tpl.innerHTML = value
    const images = Array.from(tpl.content.querySelectorAll('img')).map((e) => e.src)
    const text = tpl.content.textContent?.replace(/\s/g, '')
    document.execCommand('insertHTML', false, value)
    return (
      text === el.textContent?.replace(/\s/g, '') &&
      images.length === el.querySelectorAll('img').length &&
      images.every((url, i) => url === el.querySelectorAll('img')[i].src)
    )
  }, html)
  if (!ok) throw new StepError('图文排版复核失败，未保存到平台')
}

// Draft.js / ProseMirror editors own the article model. Use the same file paste
// as a writer, append each paragraph at the caret and verify the resulting order.
export async function writePositioned(
  editor: Locator,
  body: string,
  files: string[],
  timeout = 60000,
  insertPicture?: (path: string) => Promise<void>,
) {
  const { images, parts } = articlePreview(body)
  const ids = inlineIds(body)
  if (
    !ids.length ||
    ids.length !== files.length ||
    images.some((i) => !ids.includes(i.src.slice(6)) || !i.src.startsWith('media:'))
  )
    throw new StepError('正文插图与本机素材不匹配，已停止提交')
  const ordered = new Map(ids.map((id, n) => [id, files[n]]))
  const snapshot = () =>
    editor.evaluate((el, baidu) => {
      const text = [''],
        sources: string[] = []
      const walker = el.ownerDocument.createTreeWalker(
        el,
        NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
      )
      let node: Node | null
      while ((node = walker.nextNode())) {
        if (
          node.parentElement?.closest(
            'script,style,button,figcaption,.syl-placeholder[contenteditable=false]',
          )
        )
          continue
        // Toutiao stores each image twice: a hidden <templ> plus the editing
        // controls and live preview in <mask>. Only count the visible image.
        if (node.parentElement?.closest('templ')) continue
        if (baidu && node.parentElement?.closest('.bjh-image-func-wrapper')) continue
        const caption = baidu && node.parentElement?.closest('.bjh-image-caption')
        if (caption && caption.textContent === caption.getAttribute('data-bjh-caption-text')) continue
        if (node.nodeType === 3) {
          if (!node.parentElement?.closest('mask .pgc-image')) {
            const content = node.textContent ?? ''
            text[text.length - 1] += baidu ? content.replace(/^\u200d/, '') : content
          }
        } else if (node.nodeName === 'IMG') {
          const img = node as HTMLImageElement
          const container = img.closest('.img-loading-container')
          // Baijiahao's UEditor can leave an http attribute after the browser
          // has loaded the actual image via HTTPS. Check the rendered source.
          const source = baidu
            ? img.complete && img.naturalWidth > 0
              ? img.currentSrc
              : ''
            : img.getAttribute('src') || ''
          sources.push(container && !container.classList.contains('success') ? '' : source)
          text.push('')
        }
      }
      return { text, sources }
    }, !!insertPicture)
  const normalize = (value: string) => value.replace(/[\s\u200b\ufeff]/g, '')
  const prior = await snapshot()
  if (prior.sources.length || normalize(prior.text.join('')))
    throw new StepError('编辑器已有内容，未上传插图')
  await editor.click()
  const moveToEnd = async () => {
    await editor.focus()
    await editor.press('ControlOrMeta+End')
  }
  const uploaded: string[] = []
  for (const [i, part] of parts.entries()) {
    if (i) await moveToEnd()
    if (part) {
      // Each paragraph needs a real editor block. A multiline insert is
      // otherwise persisted as a single block by Draft.js and ProseMirror.
      const lines = part.replace(/^\n+|\n+$/g, '').split(/\n+/)
      for (const [n, line] of lines.entries()) {
        if (n) await editor.page().keyboard.press('Enter')
        if (line) await editor.page().keyboard.insertText(line)
      }
      await sleep(180)
    }
    if (i === images.length) break
    await moveToEnd()
    const picture = ordered.get(images[i].src.slice(6))!
    if (insertPicture) await insertPicture(picture)
    else await pasteImage(editor, picture)
    const until = Date.now() + timeout
    while (Date.now() < until) {
      await sleep(250)
      const { sources } = await snapshot()
      if (sources.length > i + 1) throw new StepError('编辑器新增图片数量异常，未提交')
      if (sources.length === i + 1 && /^https:\/\/[^\s"<>]+$/i.test(sources[i])) {
        uploaded.push(sources[i])
        break
      }
    }
    if (uploaded.length !== i + 1)
      throw new StepError('第 ' + (i + 1) + ' 张正文图片未取得平台地址，未提交')
  }
  await sleep(450)
  const result = await snapshot()
  if (
    result.sources.length !== images.length ||
    result.sources.some((src, i) => src !== uploaded[i]) ||
    result.text.length !== parts.length ||
    parts.some((part, i) => normalize(part) !== normalize(result.text[i]))
  )
    throw new StepError('正文文字或插图顺序与原稿不一致，已停止提交')
}
