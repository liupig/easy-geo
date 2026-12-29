import type { PlatformModule, BufferModule } from './definition.ts'
import { youtube } from './youtube.ts'
import { tiktok } from './tiktok.ts'
import { instagram } from './instagram.ts'
import { facebook } from './facebook.ts'
import { x } from './x.ts'
import { threads } from './threads.ts'
import { linkedin } from './linkedin.ts'
import { bluesky } from './bluesky.ts'
import { pinterest } from './pinterest.ts'
import { googlebusiness } from './googlebusiness.ts'
import { mastodon } from './mastodon.ts'
import { substack } from './substack.ts'
import { douyin } from './douyin.ts'
import { xiaohongshu } from './xiaohongshu.ts'
import { bilibili, biliCategories, biliDeclarations } from './bilibili.ts'
import { kuaishou } from './kuaishou.ts'
import { weibo } from './weibo.ts'
import { csdn } from './csdn.ts'
import { juejin, categories } from './juejin.ts'
import { zhihu } from './zhihu.ts'
import { toutiao } from './toutiao.ts'
import { cnblogs } from './cnblogs.ts'
import { channels } from './channels.ts'
import { wechat } from './wechat.ts'
import { baijiahao } from './baijiahao.ts'
import { sohu } from './sohu.ts'
import { netease } from './netease.ts'
import { penguin } from './penguin.ts'
import { jianshu } from './jianshu.ts'
import type { ArticleModule } from './definition.ts'
import { devto } from './devto.ts'
import { github } from './github.ts'
import { wordpress } from './wordpress.ts'
import { qiita } from './qiita.ts'

// Only registration point. Keys are stable API and SQLite identifiers.
export const adapters = {
  douyin,
  xiaohongshu,
  bilibili,
  kuaishou,
  weibo,
  csdn,
  juejin,
  zhihu,
  toutiao,
  cnblogs,
  channels,
  wechat,
  baijiahao,
  sohu,
  netease,
  penguin,
  jianshu,
  youtube,
  tiktok,
  instagram,
  facebook,
  x,
  threads,
  linkedin,
  bluesky,
  pinterest,
  googlebusiness,
  mastodon,
  substack,
  devto,
  github,
  wordpress,
  qiita,
} satisfies Record<string, PlatformModule | BufferModule | ArticleModule>
export type Platform = keyof typeof adapters

export function browserAdapter(id: Platform) {
  const a = adapters[id]
  if (a.provider === 'buffer') throw Error('海外平台请连接 Buffer')
  if (a.provider === 'articleApi') throw Error('请连接技术文章 API')
  return a
}
export function bufferAdapter(id: Platform) {
  const a = adapters[id]
  if (a.provider !== 'buffer') throw Error('该平台使用浏览器登录')
  return a
}

// Compatibility for consumers of the option lists exported by catalog.ts.
export const publicChoices = { biliCategories, biliDeclarations, categories }
