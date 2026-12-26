export const kinds = { video: '视频', photo: '图文', article: '文章', post: '动态' } as const
export type Kind = keyof typeof kinds
export const categories = ['后端', '前端', 'Android', 'iOS', '人工智能', '开发工具', '代码人生', '阅读']
export const biliDeclarations = [
  '内容无需标注',
  '含AI生成内容',
  '含虚构演绎内容',
  '内容含营销信息',
  '个人观点，仅供参考',
] as const
export const biliCategories = [
  '影视',
  '娱乐',
  '音乐',
  '舞蹈',
  '动画',
  '绘画',
  '鬼畜',
  '游戏',
  '资讯',
  '知识',
  '人工智能',
  '科技数码',
  '汽车',
  '时尚美妆',
  '家装房产',
  '户外潮流',
  '健身',
  '体育运动',
  '手工',
  '美食',
  '小剧场',
  '旅游出行',
  '三农',
  '动物',
  '亲子',
  '健康',
  '情感',
  'vlog',
  '生活兴趣',
  '生活经验',
] as const
export const catalog = [
  { id: 'douyin', name: '抖音', kinds: ['video'], icon: 'douyin.ico' },
  { id: 'xiaohongshu', name: '小红书', kinds: ['video', 'photo'], icon: 'xiaohongshu.ico' },
  { id: 'bilibili', name: '哔哩哔哩', kinds: ['video', 'photo', 'post'], icon: 'bilibili.ico' },
  { id: 'kuaishou', name: '快手', kinds: ['video'], icon: 'kuaishou.ico' },
  { id: 'weibo', name: '微博', kinds: ['photo', 'post'], icon: 'weibo.ico' },
  { id: 'csdn', name: 'CSDN', kinds: ['article'], icon: 'csdn.ico' },
  { id: 'juejin', name: '稀土掘金', kinds: ['article'], icon: 'juejin.png' },
  { id: 'zhihu', name: '知乎', kinds: ['article'], icon: 'zhihu.png' },
  { id: 'toutiao', name: '今日头条', kinds: ['article'], icon: 'toutiao.png' },
  { id: 'cnblogs', name: '博客园', kinds: ['article'], icon: 'cnblogs.ico' },
] as const
export type Platform = (typeof catalog)[number]['id']
export const site = (id: Platform) => catalog.find((p) => p.id === id)!
export const supports = (id: Platform, kind: Kind) => (site(id).kinds as readonly Kind[]).includes(kind)
export type Account = {
  id: Platform
  state: 'offline' | 'opening' | 'connected' | 'expired'
  message: string
  updated: number
}
export type Media = { id: string; name: string; kind: 'video' | 'photo'; size: number }
export type Variant = {
  title?: string
  body?: string
  tags?: string[]
  summary?: string
  category?: string
  biliCategory?: string
  biliCover?: number
}
export type Draft = {
  variants?: Partial<Record<Platform, Variant>>
  brief?: string
  summary?: string
  biliCover?: number
  kind: Kind
  title: string
  body: string
  tags: string[]
  media: string[]
  platforms: Platform[]
  original: boolean
  category: string
  biliDeclaration?: string
  biliCategory?: string
}
export const status = {
  queued: '排队中',
  preparing: '填写中',
  submitting: '提交中',
  accepted: '平台已接收',
  failed: '未提交',
  expired: '需重新登录',
  unknown: '待核实',
  canceled: '已取消',
}
export type Delivery = {
  platform: Platform
  state: keyof typeof status
  message: string
  updated: number
}
export type Job = { id: string; created: number; draft: Draft; deliveries: Delivery[] }
export const active = (d: Delivery) => ['queued', 'preparing', 'submitting'].includes(d.state)
export const blank = (kind: Kind): Draft => ({
  kind,
  variants: undefined,
  brief: undefined,
  biliCategory: undefined,
  biliDeclaration: undefined,
  title: '',
  body: '',
  tags: [],
  platforms: [],
  media: [],
  original: false,
  category: '',
})
export const withTags = (d: Draft) => [d.body, ...d.tags.map((t) => '#' + t)].filter(Boolean).join(' ')
export const postText = (d: Draft) => [d.title, withTags(d)].filter(Boolean).join('\n')
