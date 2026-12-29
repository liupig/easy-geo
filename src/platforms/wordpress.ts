import type { ArticleModule } from './definition.ts'
export const wordpress: ArticleModule = {
  provider: 'articleApi',
  name: 'WordPress',
  icon: 'wordpress.svg',
  group: 'tech',
  region: 'global',
  url: 'https://wordpress.org/documentation/',
  formats: {
    article: {
      titleMax: 100,
      extra: [{ key: 'summary', label: '文章摘要', owner: 'ai', type: 'text', max: 120 }],
      style: '独立站原文。分节说明问题、解决步骤和出处，Markdown 会转换为 HTML。',
    },
  },
}
