import {
  type Platform,
  type Kind,
  type Draft,
  type Variant,
  site,
  biliDeclarations,
  biliCategories,
  categories,
} from './catalog.ts'

type Key = keyof Variant | 'biliDeclaration' | 'original'
export type Field = {
  key: Key
  label: string
  type: 'text' | 'longtext' | 'tags' | 'choice' | 'boolean' | 'number'
  owner: 'ai' | 'user' | 'setting'
  required?: boolean
  max?: number
  choices?: readonly string[]
  hint?: string
}
const guidance: Record<Platform, string> = {
  douyin: '标题用一句提问，引出一个具体画面或动作。描述简短有节奏，话题紧扣内容。',
  xiaohongshu: '标题从画面细节或实用亮点切入，像给朋友的推荐。正文用短段分享，不编造个人经历。',
  bilibili: '标题突出体裁、作品名和主题，简介写已知的作品信息。标签兼顾主题与风格。',
  kuaishou: '用一句口语作标题，邀请大家一起看。标题与描述会拼在一起，避免重复第一句。',
  weibo: '短句传达一个重点，可以用自然提问邀请讨论，避免堆叠标签。',
  csdn: '标题以技术关键词开头，写清具体任务。正文用 Markdown 交代方法和验证步骤，保留原始代码。',
  juejin:
    '以痛点或踩坑场景开头拟标题。用 Markdown 写给开发者，交代取舍、实现和可复现结果，使用已有技术标签。',
  zhihu: '标题用「为什么」或「如何」开头的问句，用纯文本展开依据和局限，不编造案例或引用。',
  toutiao: '标题用白话说清影响或结果。正文写清背景和关键细节，用纯文本短段落，避免夸张。',
  cnblogs: '标题以「实践笔记」开头。用技术记录的口吻交代环境、步骤、现象、结论，保留命令和代码。',
}
const manual: Partial<Record<Platform, string[]>> = {
  bilibili: [
    '添加分 P',
    '转载来源及授权声明',
    '参与话题活动',
    '定时发布',
    '加入合集',
    '商业推广',
    '视频元素及互动管理',
  ],
  xiaohongshu: ['原创及内容类型声明', 'PK 封面', '章节与合集', '关联活动', '可见范围与定时发布'],
  douyin: [
    '自主声明',
    '视频章节',
    '关联活动与合集',
    '同时发布到其他账号',
    '可见范围、下载权限与发布时间',
  ],
  kuaishou: ['作者声明', '视频章节与 PK 封面', '活动与关联热点', '地点', '下载、同城展示与发布时间'],
}
export function specFor(id: Platform, kind: Kind) {
  const bili = id === 'bilibili' && kind === 'video'
  const technical = id === 'csdn' || id === 'juejin'
  const fields: Field[] = []
  if (kind !== 'post')
    fields.push({
      key: 'title',
      label: '标题',
      type: 'text',
      required: true,
      owner: 'ai',
      max: id === 'xiaohongshu' ? 20 : id === 'douyin' ? 30 : bili ? 80 : 100,
    })
  fields.push({
    key: 'body',
    label: bili ? '视频简介' : kind === 'video' ? '作品描述' : '正文',
    type: 'longtext',
    owner: 'ai',
    required: kind !== 'video',
    max: bili ? 2000 : id === 'xiaohongshu' || id === 'douyin' ? 1000 : 100000,
  })
  if (kind !== 'article' || technical)
    fields.push({
      key: 'tags',
      label: technical || bili ? '标签' : '话题',
      type: 'tags',
      owner: 'ai',
      max: bili ? 10 : 5,
      required: bili || technical,
      hint: '用字符串数组，每项最多 30 字，不加 #，不重复',
    })
  if (bili) {
    fields.push(
      {
        key: 'biliCategory',
        label: '分区',
        type: 'choice',
        choices: biliCategories,
        owner: 'ai',
        hint: '留空沿用平台推荐，歌曲或 MV 优先选择音乐',
      },
      {
        key: 'biliCover',
        label: '推荐封面',
        type: 'number',
        owner: 'setting',
        choices: ['1', '2', '3', '4', '5'],
        hint: '按系统推荐视频帧的顺序选取，默认第 1 张。不要猜测帧内画面。',
      },
      {
        key: 'biliDeclaration',
        label: '创作声明',
        type: 'choice',
        owner: 'user',
        required: true,
        choices: biliDeclarations,
        hint: '必须来自用户明确说明，填写在共用稿顶层。转载稿暂未支持。',
      },
    )
  }
  if (technical)
    fields.push({
      key: 'summary',
      label: '文章摘要',
      type: 'longtext',
      owner: 'ai',
      max: id === 'csdn' ? 120 : 90,
      hint: '省略时使用平台摘要或正文开头',
    })
  if (id === 'juejin')
    fields.push({
      key: 'category',
      label: '文章分类',
      type: 'choice',
      owner: 'ai',
      required: true,
      choices: categories,
    })
  if (id === 'csdn')
    fields.push({
      key: 'original',
      label: '本人原创确认',
      type: 'boolean',
      owner: 'user',
      required: true,
      hint: '仅用户明确确认后在共用稿顶层设置 true',
    })
  return {
    id,
    name: site(id).name,
    kind,
    style: id === 'bilibili' && !bili ? '简洁的社区动态，用一个场景或细节与读者交流。' : guidance[id],
    media: kind === 'video' ? '1 个 MP4 或 MOV' : kind === 'photo' ? '1 至 9 张 JPG 或 PNG' : '不带附件',
    textLimit: id === 'xiaohongshu' || id === 'douyin' ? 1000 : undefined,
    fields,
    unmanaged: kind === 'video' || (kind === 'photo' && id === 'xiaohongshu') ? (manual[id] ?? []) : [],
  }
}
export type Spec = ReturnType<typeof specFor>
export function variantErrors(spec: Spec, variant: Variant) {
  const errors: string[] = []
  for (const key of Object.keys(variant)) {
    if (!spec.fields.some((f) => f.key === key && f.owner !== 'user'))
      errors.push(spec.name + ' 不接受独立字段 ' + key)
  }
  return errors
}
// Projection is shared by the workbench, API preview and actual delivery/retry.
export function resolved(d: Draft, id: Platform): Draft {
  const { variants, brief, ...base } = d
  const merged = { ...base, ...variants?.[id], platforms: [id] }
  const keys = new Set(specFor(id, d.kind).fields.map((f) => f.key))
  if (!keys.has('category')) merged.category = ''
  if (!keys.has('summary')) delete merged.summary
  if (!keys.has('biliDeclaration')) {
    delete merged.biliDeclaration
    delete merged.biliCategory
    delete merged.biliCover
  }
  if (!keys.has('original')) merged.original = false
  if (!keys.has('tags')) merged.tags = []
  if (!keys.has('title')) merged.title = ''
  return merged
}
