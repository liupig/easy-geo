import MarkdownIt from 'markdown-it'

// Keep Markdown-it in charge of escapes, fenced examples, inline code, links and
// references. Remember the spelling of real image tokens for lossless rewrites.
export const md = new MarkdownIt({ html: false, linkify: false, breaks: true })
const safeLink = md.validateLink.bind(md)
md.validateLink = (url) => /^file:/i.test(url) || (safeLink(url) && !/^data:/i.test(url))
function inlineRule(name: string) {
  const rules = md.inline.ruler.getRules('')
  md.inline.ruler.disable(name)
  const rest = new Set(md.inline.ruler.getRules(''))
  md.inline.ruler.enable(name)
  return rules.find((fn) => !rest.has(fn))!
}
const parseImage = inlineRule('image')
const parseLink = inlineRule('link')
// A thumbnail often links to the very same local file. Replace its whole
// wrapper when importing so that the original path cannot escape in the link.
md.inline.ruler.at('link', (state, silent) => {
  const start = state.pos
  if (!state.src.startsWith('[![', start) || silent) return parseLink(state, silent)
  const ok = parseLink(state, false)
  if (ok) {
    const [open, img, close] = state.tokens.slice(-3)
    if (open?.type === 'link_open' && img?.type === 'image' && close?.type === 'link_close') {
      const href = String(open.attrGet('href') ?? '')
      const src = String(img.attrGet('src') ?? '')
      const raw = state.src.slice(start, state.pos)
      if (
        localImage(src) &&
        imagePath(href) === imagePath(src) &&
        raw.startsWith('[' + img.meta?.raw + '](')
      ) {
        img.meta = { ...img.meta, raw, pos: start }
        open.meta = { localThumbnail: true }
      }
    }
  }
  return ok
})
// Markdown-it maps table rows to source lines, but individual cells have
// no map. Retain the cell offset to distinguish repeated content and code.
md.core.ruler.after('block', 'image_cell_positions', (state) => {
  if (!state.src.includes('|')) return
  const lines = state.src.split('\n')
  let row: [number, number] | null = null,
    offset = 0
  for (const t of state.tokens) {
    if (t.type === 'tr_open') {
      row = t.map
      offset = 0
    }
    if (t.type === 'tr_close') row = null
    if (!row || t.type !== 'inline' || t.map) continue
    const line = lines[row[0]]
    const start = line.indexOf(t.content, offset)
    if (start < 0) continue
    t.map = row
    t.meta = { cell: start }
    offset = start + t.content.length
  }
})
type Position = { raw: string; pos: number; reference: boolean }
md.inline.ruler.at('image', (state, silent) => {
  const start = state.pos
  if (!state.src.startsWith('![', start)) return false
  if (!parseImage(state, silent)) {
    // Some desktop Markdown editors leave spaces in file names unescaped.
    const match = /^!\[([^\]\n]*)\]\(([^<>\r\n]*?\.[a-z0-9]{1,10})(?:[ \t]+["']([^"'\n]*)["'])?\)/i.exec(
      state.src.slice(start, state.posMax),
    )
    if (!match || !match[2].includes(' ') || /[\r\n]|\]\(/.test(match[2])) return false
    if (!silent) {
      const t = state.push('image', 'img', 0)
      t.content = match[1]
      const alt = new state.Token('text', '', 0)
      alt.content = t.content
      t.children = [alt]
      t.attrSet('alt', '')
      t.attrSet('src', md.normalizeLink(match[2].trim()))
      if (match[3]) t.attrSet('title', match[3])
    }
    state.pos = start + match[0].length
  }
  if (!silent) {
    const raw = state.src.slice(start, state.pos)
    const t = state.tokens[state.tokens.length - 1]
    t.meta = { raw, pos: start, reference: !raw.startsWith('![' + t.content + '](') }
  }
  return true
})
// Import only the image source and alternative text. Never enable arbitrary HTML.
md.inline.ruler.before('html_inline', 'local_img', (state, silent) => {
  if (state.src[state.pos] !== '<') return false
  const match = /^<img\b[^<>]*>/i.exec(state.src.slice(state.pos, state.posMax))
  if (!match) return false
  const attr = (key: string) => {
    const m = new RegExp(
      '\\s' + key + '\\s*=\\s*(?:"([^"]*)"|\\x27([^\\x27]*)\\x27|([^\\s>]+))',
      'i',
    ).exec(match[0])
    return m ? md.utils.unescapeAll(m[1] ?? m[2] ?? m[3]) : ''
  }
  const src = attr('src')
  if (!src) return false
  if (!silent) {
    const t = state.push('image', 'img', 0)
    t.content = attr('alt')
    const text = new state.Token('text', '', 0)
    text.content = t.content
    t.children = [text]
    t.attrSet('alt', '')
    t.attrSet('src', md.normalizeLink(src))
    if (attr('title')) t.attrSet('title', attr('title'))
    t.meta = { raw: match[0], pos: state.pos, reference: false }
  }
  state.pos += match[0].length
  return true
})

type Reference = { start: number; end: number; src: string }
const blocks = md.block.ruler.getRules('')
md.block.ruler.disable('reference')
const otherBlocks = new Set(md.block.ruler.getRules(''))
md.block.ruler.enable('reference')
const reference = blocks.find((fn) => !otherBlocks.has(fn))!
md.block.ruler.at('reference', (state, start, end, silent) => {
  const ok = reference(state, start, end, silent)
  if (ok && !silent && state.env?.imageDefinitions) {
    const line = state.src.slice(state.bMarks[start] + state.tShift[start], state.eMarks[start])
    const label = /^\[([^\]]+)\]:/.exec(line)?.[1]
    const ref = label && state.env.references?.[md.utils.normalizeReference(label)]
    if (ref) (state.env.imageDefinitions as Reference[]).push({ start, end: state.line, src: ref.href })
  }
  return ok
})

export function localImage(src: string) {
  return !/^media:|^https?:|^\/\//i.test(src)
}
export function imagePath(src: string) {
  let path = src
    .replace(/^file:\/\/(?:localhost)?\/(?=[a-z]:)/i, '')
    .replace(/^file:\/\/(?:localhost)?(?=\/)/i, '')
  try {
    path = decodeURIComponent(path)
  } catch {
    /* A literal percent sign is a valid filename. */
  }
  return path.replaceAll('\\', '/').normalize('NFC')
}

export function rewriteImages(
  input: string,
  change: (src: string, index: number) => string | undefined,
) {
  const body = input.replace(/\r\n?/g, '\n')
  const imageDefinitions: Reference[] = []
  const tokens = md.parse(body, { imageDefinitions })
  const offsets = [0]
  for (let i = 0; i < body.length; i++) if (body[i] === '\n') offsets.push(i + 1)
  const edits: { at: number; end: number; value: string }[] = []
  const refs = new Set<string>()
  const links = new Set<string>()
  let cursor = 0,
    index = 0
  for (const t of tokens) {
    if (t.type !== 'inline' || !t.map || !t.children) continue
    const from = offsets[t.map[0]],
      to = offsets[t.map[1]] ?? body.length
    for (const child of t.children) {
      if (child.type === 'link_open' && !child.meta?.localThumbnail)
        links.add(String(child.attrGet('href') ?? ''))
      if (child.type !== 'image') continue
      const src = String(child.attrGet('src') ?? '')
      const meta = child.meta as Position
      const start = t.content.lastIndexOf('\n', meta.pos - 1) + 1
      const line = t.map[0] + t.content.slice(0, start).split('\n').length - 1
      const prefix = t.content.slice(start, meta.pos)
      const search = Math.max(
        from + Number(t.meta?.cell ?? 0),
        offsets[line] ?? from,
        cursor - prefix.length,
      )
      const offset = body.indexOf(prefix + meta.raw, search)
      const at = offset < 0 ? -1 : offset + prefix.length
      if (at < cursor || at < from || at + meta.raw.length > to)
        throw Error('无法确认第 ' + (line + 1) + ' 行的插图位置，请将该图单独放在一行')
      cursor = at + meta.raw.length
      const target = change(src, index++)
      if (target === undefined) continue
      if (meta.reference) refs.add(src)
      const alt = meta.raw.startsWith('<') ? child.content.replace(/([\\[\]])/g, '\\$1') : child.content
      const title = String(child.attrGet('title') ?? '')
      const suffix = title ? ' "' + title.replace(/(["\\])/g, '\\$1') + '"' : ''
      const value = target ? '![' + alt + '](' + target + suffix + ')' : ''
      edits.push({ at, end: cursor, value })
    }
  }
  for (const def of imageDefinitions) {
    if (!refs.has(def.src)) continue
    if (links.has(def.src)) throw Error('插图与普通链接共用同一条引用，请分开引用')
    edits.push({ at: offsets[def.start], end: offsets[def.end] ?? body.length, value: '' })
  }
  let result = '',
    last = 0
  for (const edit of edits.sort((a, b) => a.at - b.at)) {
    if (edit.at < last) throw Error('插图引用重叠，请检查 Markdown')
    result += body.slice(last, edit.at) + edit.value
    last = edit.end
  }
  return result + body.slice(last)
}
