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
export type Draft = {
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
export function issues(d: Draft, accounts: Account[], media: Media[]) {
  const errors: string[] = []
  if (d.kind !== 'post' && !d.title.trim()) errors.push('请填写标题')
  if (d.kind !== 'video' && !d.body.trim()) errors.push('请填写正文')
  if (d.kind === 'video' && d.media.length !== 1) errors.push('请上传一个视频')
  if (d.kind === 'photo' && (d.media.length < 1 || d.media.length > 9))
    errors.push('请上传 1 至 9 张图片')
  if (d.media.some((id) => !media.some((m) => m.id === id && m.kind === d.kind)))
    errors.push('素材缺失或类型不匹配')
  if (d.tags.length > 5 || d.tags.some((t) => t.length > 30))
    errors.push('最多 5 个标签，每个标签不超过 30 字')
  if (!d.platforms.length) errors.push('请选择发布平台')
  for (const id of d.platforms) {
    const name = site(id).name
    if (!supports(id, d.kind)) errors.push(name + ' 不支持此内容类型')
    if (!accounts.some((a) => a.id === id && a.state === 'connected')) errors.push('请先登录' + name)
    const titleLimit = id === 'xiaohongshu' ? 20 : id === 'douyin' ? 30 : id === 'bilibili' ? 80 : 100
    if (Array.from(d.title).length > titleLimit) errors.push(name + ' 标题最多 ' + titleLimit + ' 字')
    if (id === 'bilibili' && d.kind === 'video') {
      if (!biliDeclarations.some((x) => x === d.biliDeclaration)) errors.push('请选择 B 站创作声明')
      if (d.biliCategory && !biliCategories.some((x) => x === d.biliCategory))
        errors.push('B 站分区无效')
    }
    if ((id === 'bilibili' && d.kind === 'video') || id === 'csdn') {
      if (id === 'csdn' && !d.original) errors.push(name + ' 投稿请确认原创声明')
      if (!d.tags.length) errors.push(name + ' 至少需要一个标签')
    }
    if (id === 'juejin' && (!categories.includes(d.category) || !d.tags.length))
      errors.push('请为掘金选择分类并填写标签')
    if (id === 'xiaohongshu' && Array.from(withTags(d)).length > 1000)
      errors.push('小红书正文和标签合计最多 1000 字')
  }
  return errors
}
