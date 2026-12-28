import { overseas, disclosure, type Format } from './definition.ts'
const format: Format = {
  style: '从画面中的细节切入，分段简短，话题贴合画面。',
  counting: 'instagram',
  textLimit: 2200,
  extra: [disclosure('instagramAI', 'Instagram')],
  unmanaged: ['限时动态', '协作者', '音频和贴纸'],
}
export const instagram = overseas(
  'instagram',
  'Instagram',
  'community',
  {
    video: format,
    photo: { ...format, photoLimit: 9 },
  },
  (d) => ({
    instagram: {
      type: d.kind === 'video' ? 'reel' : 'post',
      shouldShareToFeed: true,
      isAiGenerated: d.instagramAI === '含 AI 生成内容',
    },
  }),
)
