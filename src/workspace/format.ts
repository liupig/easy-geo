import type { Platform } from '../catalog.ts'
import { md, rewriteImages, imagePath, localImage } from './markdown-images.ts'
export function inlineIds(body: string) {
  if (!body.includes('media:')) return []
  return [
    ...new Set(
      articlePreview(body).images.flatMap((i) =>
        /^media:[\w-]{36}$/.test(i.src) ? [i.src.slice(6)] : [],
      ),
    ),
  ]
}
export function replaceImages(body: string, links: Map<string, string>, toLocal = false) {
  let count = 0
  const result = rewriteImages(body, (src) => {
    const url = links.get(src)
    if (url) count++
    return url
  })
  if (
    toLocal
      ? count !== articlePreview(body).images.filter((i) => links.has(i.src)).length
      : count !== articlePreview(body).images.length ||
        articlePreview(result).images.some((i) => !i.src.startsWith('https://'))
  )
    throw Error('图片未完整转存')
  return result
}
export function richArticle(body: string) {
  const tokens = md.parse(body, {})
  for (const token of tokens)
    for (const child of token.children ?? []) {
      if (child.type === 'link_open' && !/^https?:\/\//i.test(String(child.attrGet('href'))))
        child.attrSet('href', '#')
      if (child.type === 'image' && !/^https:\/\//i.test(String(child.attrGet('src'))))
        throw Error('存在未转存的插图')
    }
  return md.renderer.render(tokens, md.options, {})
}
export function articlePreview(body: string, platform?: Platform) {
  const tokens = md.parse(body, {})
  const images: { src: string; alt: string; line: number }[] = []
  const warnings: string[] = []
  const plain: string[] = [],
    lists: (number | null)[] = []
  let table = false
  const dividers: number[] = []
  for (const t of tokens) {
    if (t.type === 'ordered_list_open') lists.push(Number(t.attrGet('start') || 1))
    if (t.type === 'bullet_list_open') lists.push(null)
    if (t.type === 'bullet_list_close' || t.type === 'ordered_list_close') lists.pop()
    if (t.type === 'list_item_open') {
      const index = lists.length - 1,
        n = lists[index]
      plain.push('  '.repeat(Math.max(0, index)) + (n === null ? '• ' : n + '. '))
      if (n !== null) lists[index] = n + 1
    }
    if (t.type === 'table_open') table = true
    if (t.type === 'table_close') table = false
    if (t.type === 'tr_close') plain.push('\n')
    if (t.type === 'inline') {
      for (const child of t.children ?? []) {
        if (child.type === 'image') {
          const src = String(child.attrGet('src') ?? '')
          const line =
            (t.map?.[0] ?? 0) + t.content.slice(0, Number(child.meta?.pos ?? 0)).split('\n').length
          images.push({ src, alt: child.content, line })
          if (localImage(src))
            warnings.push(
              '第 ' + line + ' 行缺少本地图片「' + imagePath(src) + '」，请导入图片或所在文件夹',
            )
          else if (
            !/^media:[\w-]{36}$/.test(src) &&
            !(
              platform &&
              ['devto', 'github', 'wordpress', 'qiita'].includes(platform) &&
              src.startsWith('https://')
            )
          )
            warnings.push('第 ' + line + ' 行的外部图片尚未转存，请核对来源')
          dividers.push(plain.length)
          plain.push('〔图 ' + images.length + ' ' + child.content + '〕')
          child.attrSet('src', '')
        } else if (child.type === 'softbreak' || child.type === 'hardbreak') plain.push('\n')
        else if (child.type === 'link_open') {
          const href = String(child.attrGet('href') ?? '')
          if (!/^https?:\/\//i.test(href)) child.attrSet('href', '#')
          plain.push('(' + href + ') ')
        } else plain.push(child.content)
      }
      plain.push(table ? '  ' : lists.length ? '\n' : '\n\n')
    } else if (['fence', 'code_block'].includes(t.type)) {
      plain.push(t.content + '\n')
      if (t.info.trim() === 'mermaid')
        warnings.push('流程图保留源代码。请在不支持 Mermaid 的站点替换为静态图片')
    }
  }
  const kind =
    !platform ||
    platform === 'wechat' ||
    platform === 'wordpress' ||
    (images.length && !['csdn', 'juejin', 'cnblogs', 'devto', 'github', 'qiita'].includes(platform))
      ? 'html'
      : ['csdn', 'juejin', 'devto', 'qiita', 'github'].includes(platform) ||
          (platform === 'cnblogs' && images.length)
        ? 'markdown'
        : 'text'
  if (kind === 'text' && tokens.some((t) => ['table_open', 'fence', 'heading_open'].includes(t.type)))
    warnings.push('纯文本编辑器可能丢失标题、表格或代码格式')
  let figure = 0
  const html = md.renderer
    .render(tokens, md.options, {})
    .replace(/<img\b[^>]*>/g, () => '<strong data-figure="' + ++figure + '">〔插图〕</strong>')
  const formatted = tokens.some(
    (t) =>
      [
        'table_open',
        'heading_open',
        'fence',
        'code_block',
        'bullet_list_open',
        'ordered_list_open',
        'blockquote_open',
      ].includes(t.type) ||
      t.children?.some((c) =>
        ['strong_open', 'link_open', 'image', 'em_open', 'code_inline'].includes(c.type),
      ),
  )
  const parts = images.length
    ? [...dividers, plain.length].map((end, i) => plain.slice(i ? dividers[i - 1] + 1 : 0, end).join(''))
    : []
  return { images, warnings, html, text: formatted ? plain.join('').trim() : body, kind, parts }
}
