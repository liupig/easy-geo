import { type Platform, type Kind } from './catalog.ts'
import { specFor } from './options.ts'
import {
  directTextLimit,
  mediaSpec,
  needsTitle,
  type Network,
  type Format,
  type Identity,
} from './direct/catalog.ts'

export type Requirements = {
  required: string[]
  optional: string[]
  media: string
  review: string[]
  limits: string[]
}
export function regularRequirements(p: Platform, k: Kind): Requirements {
  const s = specFor(p, k)
  const required: string[] = [],
    optional: string[] = [],
    limits: string[] = []
  for (const f of s.fields) {
    const field =
      f.label +
      (f.defaultValue === undefined
        ? ''
        : '（默认' +
          (typeof f.defaultValue === 'boolean' ? (f.defaultValue ? '是' : '否') : f.defaultValue) +
          '）')
    ;(f.required ? required : optional).push(field)
    if (f.max || f.min)
      limits.push(
        f.label +
          (f.min ? ' ≥ ' + f.min : '') +
          (f.max ? ' ≤ ' + f.max : '') +
          (f.type === 'tags' ? ' 个' : f.type === 'number' ? '' : ' 字符'),
      )
  }
  if (s.textLimit) limits.push('合并文案 ≤ ' + s.textLimit)
  if (s.maxVideoBytes) limits.push('视频 ≤ ' + s.maxVideoBytes / 1024 ** 3 + ' GB')
  if (k === 'photo' || (k === 'article' && s.provider !== 'articleApi')) limits.push('本地单图 ≤ 20 MB')
  if (s.cover === 'required') required.push('横版封面')
  if (k === 'article' && s.provider !== 'articleApi') limits.push('Markdown 图片在原段落上传，缺图时停止')
  if (s.provider === 'articleApi') limits.push('保留 HTTPS 图片地址，遇到本地图片时停止')
  return { required, optional, limits, media: s.media, review: [...s.unmanaged] }
}
export function directRequirements(
  p: Network,
  f: Format,
  browser: boolean,
  account?: Identity,
): Requirements {
  const s = mediaSpec(p, f, browser),
    required: string[] = [],
    optional: string[] = [],
    review: string[] = [],
    limits: string[] = []
  const count = s.min === s.max ? String(s.max) : s.min + '–' + s.max
  const media = s.max
    ? (s.source === 'local' ? '本地文件' : '公网 HTTPS') +
      ' · ' +
      count +
      ' 个' +
      s.accept.map((t) => ({ photo: '图片', video: '视频', document: 'PDF' })[t]).join('或')
    : '无需附件'
  if (s.max && s.source === 'local') {
    if (s.accept.includes('photo'))
      limits.push('JPG / PNG ≤ ' + (p === 'youtube' ? 16 : 20) + ' MB / 张')
    if (s.accept.includes('video')) limits.push((p === 'bluesky' ? 'MP4' : 'MP4 / MOV') + ' ≤ 2 GB')
    if (f === 'document') limits.push('PDF ≤ 32 MB')
  }
  if (f !== 'story') {
    const label = f === 'thread' ? '分段正文' : f === 'group' ? '无附件时填写正文' : '正文'
    ;(!s.max || p === 'googlebusiness' || f === 'group' ? required : optional).push(label)
    limits.push(
      (f === 'thread' ? '每段' : '正文') +
        ' ≤ ' +
        directTextLimit(p, f, account) +
        ' 字符' +
        (p === 'x' ? '（加权）' : ''),
    )
  } else limits.push('文案需放进素材')
  if (needsTitle(p, f)) {
    ;(p === 'pinterest' || f === 'document' || f === 'gallery' ? optional : required).push('标题')
    limits.push('标题 ≤ ' + (f === 'event' || f === 'offer' ? 58 : f === 'gallery' ? 90 : 100) + ' 字符')
  }
  if (f === 'thread') limits.push('2–25 段，单独一行 --- 分隔')
  if (f === 'short') limits.push('方形或竖屏，最长 180 秒')
  if (f === 'group') {
    required.push('群组数字 ID')
    limits.push('单个视频或多张图片，不可混传')
  }
  if (p === 'youtube' && needsTitle(p, f))
    (browser ? review : required).push('可见性', '儿童受众', '合成内容声明')
  if ((p === 'instagram' && f !== 'story') || p === 'threads') {
    ;(p === 'threads' ? optional : required).push('AI 声明')
    if (browser) review.push('在官网复核 AI 声明')
  }
  if (p === 'tiktok') {
    required.push('素材与音乐授权')
    ;(browser ? review : required).push('直发可见范围', 'AI 与商业声明')
    if (!browser) optional.push('收件箱模式', '评论', ...(f === 'video' ? ['合拍', '拼接'] : []))
    if (account?.creator)
      limits.push('当前账号视频 ≤ ' + account.creator.max_video_post_duration_sec + ' 秒')
  }
  if (p === 'pinterest') {
    ;(browser ? review : required).push('画板')
    ;(f === 'link' ? required : optional).push('目标链接')
    if (!browser && s.accept.includes('video')) required.push('视频素材需提供封面 HTTPS 地址')
  }
  if (p === 'googlebusiness') {
    optional.push('链接')
    limits.push('正文不能直接写电话号码')
    if (f !== 'update') required.push('门店当地开始与结束时间')
    if (f === 'offer') optional.push('优惠码')
  }
  if (browser && p !== 'x' && p !== 'substack') review.push('官网最终确认')
  return { required, optional, media, review, limits }
}
