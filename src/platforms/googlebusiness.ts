import { overseas, type Format } from './definition.ts'
const format: Format = {
  style: '写门店最新动态，突出具体变化与时间，不在正文中写电话号码。',
  textLimit: 1500,
  counting: 'codepoint',
}
export const googlebusiness = overseas(
  'googlebusiness',
  'Google Business Profile',
  'media',
  { post: format, photo: { ...format, photoLimit: 1 } },
  () => ({ google: { type: 'whats_new' } }),
)
