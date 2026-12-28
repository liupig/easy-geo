import { overseas, type Format } from './definition.ts'
const format: Format = {
  style: '聚焦一个观点或进展，开门见山，留出链接与话题的空间。',
  textLimit: 280,
  counting: 'x',
}
export const x = overseas(
  'x',
  'X (Twitter)',
  'community',
  { post: format, photo: { ...format, photoLimit: 4 }, video: format },
  undefined,
  'twitter',
)
