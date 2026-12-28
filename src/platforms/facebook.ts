import { overseas, type Format } from './definition.ts'
const format: Format = {
  style: '为公共主页写一则有上下文的近况更新，结尾给出明确行动建议。',
  textLimit: 5000,
  counting: 'utf16',
}
export const facebook = overseas(
  'facebook',
  'Facebook',
  'community',
  { post: format, photo: { ...format, photoLimit: 9 }, video: format },
  () => ({ facebook: { type: 'post' } }),
)
