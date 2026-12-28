import { postText, withTags, type Draft } from './catalog.ts'
import type { Spec } from './options.ts'

// Keep previews, validation and the transmitted caption identical.
export function caption(spec: Spec, d: Draft) {
  return (spec.separateTitle ? withTags(d) : postText(d)).trim()
}

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' })
const urls = /https?:\/\/[^\s<>"，。！？]+/giu
// Locally estimate URL boundaries and emoji weights. Buffer and the destination have final say.
export function lengthFor(spec: Spec, text: string) {
  switch (spec.counting) {
    case 'instagram':
      return text.replace(/\r?\n/g, '\r\n').length
    case 'codepoint':
      return Array.from(text).length
    case 'linkedin':
      return text.replace(urls, 'x'.repeat(24)).length
    case 'mastodon':
      return text.replace(urls, 'x'.repeat(23)).replace(/(@[\w.-]+)@[\w.-]+\.[a-z]+/gi, '$1').length
    case 'x': {
      let count = 0
      for (const { segment } of graphemes.segment(text.normalize('NFC').replace(urls, 'x'.repeat(23)))) {
        count += /^[\u0000-\u10ff\u2000-\u200d\u2010-\u201f\u2032-\u2037]$/u.test(segment) ? 1 : 2
      }
      return count
    }
    case 'bluesky': {
      const shortened = text.replace(urls, (url) => {
        try {
          const parsed = new URL(url)
          return parsed.host + (parsed.pathname + parsed.search + parsed.hash).slice(0, 16)
        } catch {
          return url
        }
      })
      return Array.from(graphemes.segment(shortened)).length
    }
    default:
      return text.length
  }
}
