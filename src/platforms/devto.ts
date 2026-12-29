import type { ArticleModule } from './definition.ts'
export const devto: ArticleModule = {
  provider: 'articleApi',
  name: 'DEV.to',
  icon: 'devto.svg',
  group: 'tech',
  region: 'global',
  url: 'https://dev.to/dashboard',
  formats: {
    article: {
      titleMax: 100,
      tags: 'optional',
      maxTags: 4,
      extra: [
        {
          key: 'canonicalUrl',
          type: 'text',
          owner: 'setting',
          max: 2048,
          label: '原文 HTTPS 地址',
          hint: '已在其他网站发布的原文，可留空',
        },
      ],
      style: '用英语写可复现的开发教程，披露 AI 辅助情况，避免推广和未经核对的转载。',
    },
  },
}
