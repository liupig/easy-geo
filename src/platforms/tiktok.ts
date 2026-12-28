import { overseas, requiredChoice, disclosure, type Format } from './definition.ts'
const format: Format = {
  style: '用一个具体画面开头，节奏明快，保留简短的主题标签。',
  extra: [
    disclosure('tiktokAI', 'TikTok'),
    requiredChoice('tiktokBrand', 'TikTok 商业内容', ['非商业内容', '推广自己的品牌', '付费品牌合作']),
  ],
}
export const tiktok = overseas(
  'tiktok',
  'TikTok',
  'video',
  {
    video: { ...format, textLimit: 2200 },
    photo: { ...format, titleMax: 90, textLimit: 4000, separateTitle: true, photoLimit: 9 },
  },
  (d) => ({
    tiktok: {
      title: d.kind === 'photo' ? d.title : undefined,
      isAiGenerated: d.tiktokAI === '含 AI 生成内容',
      isBrandOrganic: d.tiktokBrand === '推广自己的品牌',
      isBrandedContent: d.tiktokBrand === '付费品牌合作',
    },
  }),
)
