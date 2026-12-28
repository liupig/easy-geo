import { articlePreview } from './format.ts'
import { imagePath, localImage, rewriteImages } from './markdown-images.ts'
export type ImportKind = 'article' | 'photo'
export const imageFile = /\.(?:jpe?g|png|webp|gif|avif)$/i
export const markdownFile = /\.(?:md|markdown|mdown)$/i
export function planMarkdown(input: string, kind: ImportKind, maxPhotos = 9) {
  const source = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (source.length > 100000) throw Error('Markdown 超过 10 万字，请分篇导入')
  const first = /^\s*#[ \t]+([^\n]+)(?:\n|$)/.exec(source)
  const heading =
    first && !articlePreview(first[1]).images.length && !/!\[|<img\b/i.test(first[1]) ? first : null
  const title = heading?.[1].replace(/\s+#+\s*$/, '').trim() ?? ''
  const body = heading ? source.slice(heading[0].length).trimStart() : source
  const images = articlePreview(body).images.map((i) => ({
    ...i,
    path: localImage(i.src) ? imagePath(i.src) : '',
  }))
  const local = images.filter((i) => localImage(i.src))
  const invalid = local.find((i) => !imageFile.test(i.path) || /[\x00-\x1f]/.test(i.path))
  if (invalid)
    throw Error('第 ' + invalid.line + ' 行图片格式或路径无效，请使用 JPG、PNG、静态 WebP、GIF 或 AVIF')
  const paths = [...new Set(local.map((i) => i.path))]
  if (images.some((i) => /^media:/i.test(i.src) && !/^media:[a-f0-9-]{36}$/i.test(i.src)))
    throw Error('素材编号格式错误')
  const remote = images.filter((i) => /^https?:|^\/\//i.test(i.src))
  if (kind === 'photo' && remote.length) throw Error('图文需要本地图片，请先把外链图片保存到稿件目录')
  if (kind === 'photo' && !images.length) throw Error('未找到图文配图，请选择带图片的 Markdown')
  if (kind === 'photo' && new Set(images.map((i) => i.path || i.src)).size > maxPhotos)
    throw Error('图文最多 ' + maxPhotos + ' 张配图，请减少图片数量')
  // Validate every source range before copying any files.
  rewriteImages(body, () => undefined)
  return { body, title, images, paths, remote: remote.length }
}
export function importMarkdown(input: string, kind: ImportKind, ids: string[], maxPhotos = 9) {
  const plan = planMarkdown(input, kind, maxPhotos)
  if (ids.length !== plan.paths.length || ids.some((id) => !/^[a-f\d-]{36}$/i.test(id)))
    throw Error('图片与本地素材没有一一对应')
  const mapping = new Map(plan.paths.map((v, i) => [v, ids[i]]))
  const ordered = plan.images.map((i) => (i.path ? 'media:' + mapping.get(i.path) : i.src))
  const body = rewriteImages(plan.body, (src, index) =>
    kind === 'photo' ? '' : localImage(src) ? ordered[index] : undefined,
  )
  const expected = kind === 'photo' ? [] : ordered
  if (JSON.stringify(articlePreview(body).images.map((i) => i.src)) !== JSON.stringify(expected))
    throw Error('插图位置复核失败，未替换当前稿件')
  if (body.length > 100000) throw Error('转存后正文超过 10 万字，请分篇导入')
  const media = kind === 'photo' ? [...new Set(ordered.map((x) => x.slice(6)))] : []
  return {
    title: plan.title,
    body: kind === 'photo' ? body.trim().replace(/\n{3,}/g, '\n\n') : body,
    media,
  }
}

const key = (name: string) => name.normalize('NFC').replaceAll('\\', '/')
export function matchImage<T extends { name: string; webkitRelativePath: string }>(
  path: string,
  article: string,
  files: T[],
) {
  const absolute = /^(?:[a-z]:\/|\/)/i.test(path)
  const directory = key(article).split('/').slice(0, -1)
  const parts = absolute ? [] : directory.slice()
  for (const segment of key(path).split('/')) {
    if (!segment || segment === '.') continue
    if (segment === '..') {
      if (parts.length < 2) throw Error('图片不在所选文件夹内，请选择包含稿件和配图的上级目录')
      parts.pop()
    } else parts.push(segment)
  }
  const full = parts.join('/')
  const relative = files.filter((f) => !!f.webkitRelativePath)
  const loose = files.filter((f) => !f.webkitRelativePath)
  const locate = (norm: (s: string) => string) => {
    const exact = relative.filter((file) => {
      const entry = norm(key(file.webkitRelativePath))
      if (absolute) return ('/' + norm(full)).endsWith('/' + entry)
      return (
        entry === norm(full) || (!directory.length && entry.slice(entry.indexOf('/') + 1) === norm(full))
      )
    })
    if (exact.length) return exact
    return loose.filter((f) => norm(key(f.name)) === norm(parts.at(-1) ?? ''))
  }
  const matches = locate((x) => x)
  const found = matches.length ? matches : locate((x) => x.toLowerCase())
  if (found.length > 1) throw Error('有多张同名图片「' + path + '」，请选择包含原目录结构的文件夹')
  return found[0] as T | undefined
}
