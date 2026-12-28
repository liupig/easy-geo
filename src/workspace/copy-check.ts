import type { Draft } from '../shared.ts'

const content = (d: Draft) => [d.title, d.body, d.summary, d.tags.join(' ')].join('\n')
const numbers = (s: string) => s.match(/\d+(?:[.,]\d+)*[%％]?/g) ?? []
const links = (s: string) => s.match(/https?:\/\/[^\s)\]，。]+/gi) ?? []

// Compare a proposed platform draft with the original before the user applies it.
export function reviewCopy(before: Draft, after: Draft) {
  const original = content(before)
  const proposed = content(after)
  const known = new Set(numbers(original))
  const urls = new Set(links(original))
  const flags = new Set<string>()
  for (const n of numbers(proposed)) if (!known.has(n)) flags.add('请核对新增数字 ' + n)
  for (const url of links(proposed)) if (!urls.has(url)) flags.add('请核对新链接 ' + url)
  return [...flags]
}
