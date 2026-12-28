import { overseas, type Format } from './definition.ts'
const format: Format = {
  style: '写一则可以独立阅读的短札，提炼原文观点，保留出处。',
  textLimit: 10000,
  counting: 'utf16',
}
export const substack = overseas('substack', 'Substack Notes', 'media', {
  post: format,
  photo: { ...format, photoLimit: 6 },
  video: format,
})
