export * from './catalog.ts'
export * from './options.ts'
export * from './network-text.ts'
import { caption, lengthFor } from './network-text.ts'
import {
  type Draft,
  type Account,
  type Media,
  type Platform,
  site,
  supports,
  withTags,
} from './catalog.ts'
import { resolved, specFor, variantErrors } from './options.ts'
import { channelsTitleIssue } from './platforms/channelsTitle.ts'
import { toutiaoTitleLength } from './platforms/toutiaoTitle.ts'
export { toutiaoTitleLength } from './platforms/toutiaoTitle.ts'

import { articlePreview } from './workspace/format.ts'
import { localImage, imagePath } from './workspace/markdown-images.ts'
function publicImageOrLink(s: string) {
  try {
    const url = new URL(s)
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      url.hostname.includes('.') &&
      !/^(?:localhost|127\.|0\.)/i.test(url.hostname) &&
      ![...url.searchParams.keys()].some((k) =>
        /token|password|session|signature|secret|auth|^key$/i.test(k),
      )
    )
  } catch {
    return false
  }
}
export function issues(base: Draft, accounts: Account[], media: Media[]) {
  const errors: string[] = []
  if (base.kind === 'video' && base.media.length !== 1) errors.push('请上传一个视频')
  const maxPhotos = base.youtubeWeb ? 10 : 9
  if (base.kind === 'photo' && (base.media.length < 1 || base.media.length > maxPhotos))
    errors.push('请上传 1 至 ' + maxPhotos + ' 张图片')
  if (base.media.some((id) => !media.some((m) => m.id === id && m.kind === base.kind)))
    errors.push('素材缺失或类型不匹配')
  if ((base.kind === 'post' || base.kind === 'article') && base.media.length)
    errors.push('文章和动态不接受附件')
  if (!base.platforms.length) errors.push('请选择发布平台')
  for (const p of Object.keys(base.variants ?? {})) {
    if (!base.platforms.includes(p as Platform)) errors.push('独立文案包含未选择的平台 ' + p)
  }
  for (const id of base.platforms) {
    const name = site(id).name
    if (!supports(id, base.kind)) {
      errors.push(name + ' 不支持此内容类型')
      continue
    }
    const d = resolved(base, id)
    const spec = specFor(id, d.kind, !!d.youtubeWeb)
    if (id === 'channels' && d.kind === 'video') {
      const titleIssue = channelsTitleIssue(d.title)
      if (titleIssue) errors.push(titleIssue)
    }
    if (d.kind === 'article') {
      const { images } = articlePreview(d.body, id)
      if (spec.provider === 'articleApi') {
        if (images.some((i) => !publicImageOrLink(i.src)))
          errors.push(name + ' 仅支持公开的 HTTPS 插图，请先将本地图片上传到图床并替换链接')
        if (id === 'github' && d.articleSlug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(d.articleSlug))
          errors.push('GitHub 文件名仅允许小写字母、数字和单个连字符，不含路径和扩展名')
        if (id === 'devto') {
          if (d.canonicalUrl && !publicImageOrLink(d.canonicalUrl))
            errors.push('DEV.to 原文地址必须是无凭据的公开 HTTPS 链接')
          if (d.tags.some((t) => !/^[a-z0-9]{1,30}$/.test(t)))
            errors.push('DEV.to 标签仅限小写英文字母和数字')
          if (/^\s*---\s*\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.test(d.body))
            errors.push('DEV.to 请移除开头的 YAML 元数据，使用独立稿字段设置标题和原文地址')
        }
        if (id === 'qiita' && d.tags.some((t) => /\s/.test(t))) errors.push('Qiita 标签不能包含空格')
      } else {
        if (
          images.some(
            (i) =>
              i.src.startsWith('media:') &&
              !media.some((m) => m.kind === 'photo' && m.id === i.src.slice(6)),
          )
        )
          errors.push(name + ' 正文图片缺失')
        const local = images.find((i) => localImage(i.src))
        if (local)
          errors.push(
            name +
              ' 第 ' +
              local.line +
              ' 行本地图片「' +
              imagePath(local.src) +
              '」未导入，请用「导入 Markdown」匹配图片',
          )
        if (images.some((i) => !localImage(i.src) && !/^media:[a-f0-9-]{36}$/i.test(i.src)))
          errors.push(name + ' 请先在「已上传文件」将外部图片转存到素材库')
      }
    }
    if (d.kind === 'photo' && articlePreview(d.body).images.length)
      errors.push(name + ' 图文正文仍有图片引用，请用「导入 Markdown」提取配图')
    if (spec.studio) {
      if (!d.youtubeWeb || !accounts.some((a) => a.id === 'youtube' && a.youtubeWeb === d.youtubeWeb))
        errors.push('请重新选择已登录的 YouTube 网页频道')
      if (d.kind === 'photo' && media.some((m) => d.media.includes(m.id) && m.size > 16 * 1024 ** 2))
        errors.push('YouTube 社区图片每张不能超过 16 MB')
    } else if (!accounts.some((a) => a.id === id && a.state === 'connected'))
      errors.push(
        spec.provider === 'buffer'
          ? '请先通过 Buffer 连接 ' + name
          : spec.provider === 'articleApi'
            ? '请先连接 ' + name + ' 的文章 API'
            : '请先登录' + name,
      )
    if (spec.photoLimit && d.media.length > spec.photoLimit)
      errors.push(name + ' 最多上传 ' + spec.photoLimit + ' 张图片')
    if (spec.maxVideoBytes && media.some((m) => d.media.includes(m.id) && m.size > spec.maxVideoBytes!))
      errors.push(name + ' 视频上限 ' + spec.maxVideoBytes / 1024 ** 3 + ' GB')
    if (
      (spec.cover === 'required' || d.cover) &&
      !media.some((m) => m.id === d.cover && m.kind === 'photo')
    )
      errors.push(name + ' 请上传横版图片封面')
    errors.push(...variantErrors(spec, base.variants?.[id] ?? {}))
    for (const f of spec.fields) {
      const v = d[f.key]
      if (
        f.required &&
        (!v || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && v.length === 0))
      ) {
        errors.push(
          f.key === 'original'
            ? 'CSDN 仅支持原创文章，未勾选原创时不会提交'
            : name + ' 请填写' + f.label,
        )
      } else if (v && f.choices && !f.choices.includes(String(v))) {
        errors.push(f.key === 'biliCategory' ? 'B 站分区无效' : name + ' ' + f.label + '无效')
      } else if (id === 'toutiao' && f.key === 'title' && d.kind === 'article') {
        const length = toutiaoTitleLength(d.title)
        if ((f.min && length < f.min) || (f.max && length > f.max))
          errors.push(`${name}标题计为 ${length} 字，要求 ${f.hint}`)
      } else if (typeof v === 'string' && f.min && Array.from(v.trim()).length < f.min) {
        errors.push(name + ' ' + f.label + '至少 ' + f.min + ' 字')
      } else if (typeof v === 'string' && f.max && Array.from(v).length > f.max) {
        errors.push(name + ' ' + f.label + '最多 ' + f.max + ' 字')
      } else if (f.key === 'tags' && f.max && d.tags.length > f.max)
        errors.push(name + ' 最多 ' + f.max + ' 个标签')
    }
    if (spec.provider === 'buffer') {
      const text = caption(spec, d)
      if (spec.textLimit && lengthFor(spec, text) > spec.textLimit)
        errors.push(name + ' 最终文案含话题超出 ' + spec.textLimit + ' 字限制')
      if (spec.forbidAngles && /[<>]/.test(d.title + text))
        errors.push(name + ' 标题和说明不能包含尖括号')
      if (d.title.length > (spec.fields.find((f) => f.key === 'title')?.max ?? 100))
        errors.push(name + ' 标题过长，请缩短标题')
    } else if (spec.textLimit && Array.from(withTags(d)).length > spec.textLimit)
      errors.push(name + '正文和标签合计最多 ' + spec.textLimit + ' 字')
    if (
      d.tags.some((t) => t.length > 30 || !t.trim() || /[,#，\n]/.test(t)) ||
      new Set(d.tags).size !== d.tags.length
    )
      errors.push(name + ' 标签不能重复、包含井号或超过 30 字')
  }
  return [...new Set(errors)]
}
