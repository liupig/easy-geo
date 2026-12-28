import { overseas, type Format } from './definition.ts'
const format: Format = {
  style: '像对关注同一话题的朋友说话，观点具体，少用话题。',
  textLimit: 300,
  counting: 'bluesky',
}
export const bluesky = overseas('bluesky', 'Bluesky', 'community', {
  post: format,
  photo: { ...format, photoLimit: 4 },
  video: format,
})
