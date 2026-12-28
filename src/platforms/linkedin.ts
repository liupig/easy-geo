import { overseas, type Format } from './definition.ts'
const format: Format = {
  style: '面向行业同行，先给结论，再交代做法和可复用的经验。',
  textLimit: 3000,
  counting: 'linkedin',
}
export const linkedin = overseas('linkedin', 'LinkedIn', 'community', {
  post: format,
  photo: { ...format, photoLimit: 9 },
  video: format,
})
