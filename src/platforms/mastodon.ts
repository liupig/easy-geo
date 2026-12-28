import { overseas, type Format } from './definition.ts'
const format: Format = {
  style: '用简洁的社区动态交代背景，避免营销套话。',
  textLimit: 500,
  counting: 'mastodon',
}
export const mastodon = overseas('mastodon', 'Mastodon', 'community', {
  post: format,
  photo: { ...format, photoLimit: 4 },
  video: format,
})
