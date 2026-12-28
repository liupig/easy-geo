import { z } from 'zod'
import { Problem } from '../workspace/errors.ts'
import {
  directTextLimit,
  formats,
  typeNames,
  segments,
  mediaSpec,
  type DirectDraft,
  type Identity,
  type Network,
} from './catalog.ts'
import { lengthFor, specFor } from '../shared.ts'
import { isIP } from 'node:net'
const url = z
  .string()
  .trim()
  .max(4096)
  .url()
  .refine((v) => {
    const u = new URL(v)
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      u.hostname.includes('.') &&
      !isIP(u.hostname) &&
      !/(^|\.)(local|localhost|internal)$/.test(u.hostname)
    )
  }, '请填写公网 HTTPS 链接')
const flag = z.boolean().optional()
const safeId = z.string().regex(/^[\w-]{1,128}$/)
export const draftSchema = z.strictObject({
  format: z.enum(Object.keys(typeNames) as [keyof typeof typeNames, ...(keyof typeof typeNames)[]]),
  text: z.string().trim().max(100000),
  assets: z
    .array(
      z.strictObject({
        id: z.uuid().optional(),
        url: url.optional(),
        kind: z.enum(['video', 'photo', 'document']),
      }),
    )
    .max(35),
  title: z.string().trim().max(100).optional(),
  link: url.optional(),
  coverUrl: url.optional(),
  board: safeId.optional(),
  group: safeId.optional(),
  start: z.iso.datetime({ local: true }).optional(),
  end: z.iso.datetime({ local: true }).optional(),
  coupon: z.string().trim().max(100).optional(),
  privacy: z.string().min(1).max(60).optional(),
  children: flag,
  ai: flag,
  brand: z.enum(['none', 'self', 'paid']).optional(),
  comments: flag,
  duet: flag,
  stitch: flag,
  inbox: flag,
  consent: flag,
})
export function validateDirect(p: Network, d: DirectDraft, identity?: Identity, browser = false) {
  const f = d.format,
    s = mediaSpec(p, f, browser),
    a = d.assets
  const require = (ok: unknown, message: string) => {
    if (!ok) throw new Problem(message)
  }
  require((formats[p] as readonly string[]).includes(f), '平台不支持该发布类型')
  require(a.length >= s.min && a.length <= s.max, '请按发布类型选择 ' +
    s.min +
    ' 至 ' +
    s.max +
    ' 个素材')
  require(new Set(a.map((x) => x.id || x.url)).size === a.length, '请勿重复选择相同素材')
  for (const x of a) {
    require(s.accept.includes(x.kind), '素材类型与投稿不匹配')
    require(s.source === 'url' ? x.url && !x.id : x.id && !x.url, s.source === 'url'
      ? '需要平台可访问的 HTTPS 素材地址'
      : '需要已上传的本地素材')
  }
  if (f === 'group') {
    require(d.group && /^\d+$/.test(d.group), '请填写 Facebook 群组数字 ID')
    require(!a.some((x) => x.kind === 'video') || a.length === 1, '群组只接受单视频或图片')
  }
  if (!a.length || p === 'googlebusiness') require(d.text, '请填写正文')
  if (f === 'story') require(!d.text, 'Stories 不支持单独的正文，请在素材中排版')
  const parts = segments(d)
  if (f === 'thread')
    require(parts.length >= 2 &&
      parts.length <= 25 &&
      parts.every(Boolean), '串帖需 2 至 25 段，用独占一行的 --- 分隔，不可有空段')
  const textLimit = directTextLimit(p, f, identity)
  const spec = specFor(
    p,
    p === 'youtube' || p === 'tiktok'
      ? 'video'
      : p === 'instagram' || p === 'pinterest'
        ? 'photo'
        : 'post',
  )
  for (const t of parts)
    require(lengthFor(spec, t) <= textLimit, '正文或单段超过 ' + textLimit + ' 字符')
  if (p === 'youtube' && (f === 'post' || f === 'photo')) {
    require(browser, 'YouTube 社区帖子请使用网页登录')
    require(!d.title &&
      !d.privacy &&
      d.children === undefined &&
      d.ai === undefined, '社区帖子请将标题写在正文中，不使用视频设置')
  } else if (p === 'youtube') {
    require(d.title && !/[<>]/.test(d.title + d.text), '请填写标题，标题与说明不能含尖括号')
    if (!browser)
      require(['private', 'unlisted', 'public'].includes(d.privacy ?? '') &&
        d.children !== undefined &&
        d.ai !== undefined, '请指定可见性、受众和 AI 声明')
  }
  if (p === 'instagram' && f !== 'story') require(d.ai !== undefined, '请确认 AI 声明')
  if (p === 'tiktok') {
    require(d.consent, '请确认素材及音乐使用权和发布授权')
    if (browser) require(!d.inbox, '官网投稿不支持收件箱模式')
    if (!d.inbox && !browser) {
      require(d.privacy &&
        (!identity ||
          identity.creator?.privacy_level_options.includes(
            d.privacy,
          )), '请根据当前账号权限重新选择可见性')
      require(d.ai !== undefined && d.brand, '请明确 AI 与商业声明')
      require(d.brand !== 'paid' || d.privacy !== 'SELF_ONLY', '品牌合作内容不能设为私密')
      const c = identity?.creator
      require(!(
        (d.comments && c?.comment_disabled) ||
        (d.duet && c?.duet_disabled) ||
        (d.stitch && c?.stitch_disabled)
      ), '账号不允许所选互动设置')
    }
    if (f === 'gallery') require((d.title?.length ?? 0) <= 90, '图集标题最多 90 字')
  }
  if (p === 'pinterest') {
    if (!browser) require(d.board && /^\d+$/.test(d.board), '请指定 Pinterest 画板数字 ID')
    require(f !== 'link' || d.link, '外链 Pin 必须有目标链接')
    if (!browser && a[0]?.kind === 'video') require(d.coverUrl, '视频 Pin 需要 HTTPS 封面图地址')
  }
  if (p === 'googlebusiness') {
    require(!/\+?\d[\d -]{7,}\d/.test(d.text), '商家正文不能直接包含电话号码')
    if (f !== 'update') {
      require(d.title && d.title.length <= 58, '请填写不超过 58 字的活动或优惠标题')
      require(d.start &&
        d.end &&
        d.start < d.end &&
        !/[Z+]$/.test(d.start + d.end) &&
        !d.start.includes('Z'), '按门店当地时间填写有效的起止时间')
    }
  }
}
