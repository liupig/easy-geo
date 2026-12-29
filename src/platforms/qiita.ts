import type { ArticleModule } from './definition.ts'
export const qiita: ArticleModule = {
  provider: 'articleApi',
  name: 'Qiita',
  icon: 'qiita.svg',
  group: 'tech',
  region: 'global',
  url: 'https://qiita.com/',
  formats: {
    article: {
      titleMax: 100,
      tags: 'required',
      maxTags: 5,
      style: '面向日本工程师使用日语讲解复现条件、版本、代码和验证结果，遵守社区规则。',
    },
  },
}
