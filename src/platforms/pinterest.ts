import { overseas, type Format } from './definition.ts'
const format: Format = {
  style: '在标题中点明主题和用途，描述提供值得收藏的细节。',
  textLimit: 500,
  separateTitle: true,
  requireCaption: true,
  unmanaged: ['目标链接'],
}
export const pinterest = overseas(
  'pinterest',
  'Pinterest',
  'community',
  { photo: { ...format, photoLimit: 1 }, video: format },
  (d, board) => ({ pinterest: { boardServiceId: board, title: d.title } }),
)
