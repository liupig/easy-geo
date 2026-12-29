import type { ArticleModule } from './definition.ts'
export const github: ArticleModule = {
  provider: 'articleApi',
  name: 'GitHub',
  icon: 'github.svg',
  group: 'tech',
  region: 'global',
  url: 'https://github.com/',
  formats: {
    article: {
      titleMax: 100,
      extra: [
        {
          key: 'articleSlug',
          label: '文档文件名（不含 .md）',
          type: 'text',
          owner: 'setting',
          required: true,
          max: 96,
          hint: '仅限小写字母、数字和连字符。写入所选分支的 docs/articles/，已有文件会停止。',
        },
      ],
      style: '用 Markdown 描述项目、适用版本、运行示例和常见问题。标题会作为一级标题写入文档。',
    },
  },
}
