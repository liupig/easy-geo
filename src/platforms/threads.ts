import { overseas, type Format } from './definition.ts'
const format: Format = {
  style: '用轻松的口吻分享观察，以自然的问题邀请讨论。',
  textLimit: 500,
  counting: 'codepoint',
}
export const threads = overseas('threads', 'Threads', 'community', {
  post: format,
  photo: { ...format, photoLimit: 9 },
  video: format,
})
