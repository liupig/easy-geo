export * from './catalog.ts'
export * from './options.ts'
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

export function issues(base: Draft, accounts: Account[], media: Media[]) {
  const errors: string[] = []
  if (base.kind === 'video' && base.media.length !== 1) errors.push('请上传一个视频')
  if (base.kind === 'photo' && (base.media.length < 1 || base.media.length > 9))
    errors.push('请上传 1 至 9 张图片')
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
    if (!accounts.some((a) => a.id === id && a.state === 'connected')) errors.push('请先登录' + name)
    const d = resolved(base, id)
    const spec = specFor(id, d.kind)
    errors.push(...variantErrors(spec, base.variants?.[id] ?? {}))
    for (const f of spec.fields) {
      const v = d[f.key]
      if (
        f.required &&
        (!v || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && v.length === 0))
      ) {
        errors.push(f.key === 'biliDeclaration' ? '请选择 B 站创作声明' : name + ' 请填写' + f.label)
      } else if (v && f.choices && !f.choices.includes(String(v))) {
        errors.push(f.key === 'biliCategory' ? 'B 站分区无效' : name + ' ' + f.label + '无效')
      } else if (typeof v === 'string' && f.max && Array.from(v).length > f.max) {
        errors.push(name + ' ' + f.label + '最多 ' + f.max + ' 字')
      } else if (f.key === 'tags' && f.max && d.tags.length > f.max)
        errors.push(name + ' 最多 ' + f.max + ' 个标签')
    }
    if (spec.textLimit && Array.from(withTags(d)).length > spec.textLimit)
      errors.push(name + '正文和标签合计最多 ' + spec.textLimit + ' 字')
    if (
      d.tags.some((t) => t.length > 30 || !t.trim() || /[,#，\n]/.test(t)) ||
      new Set(d.tags).size !== d.tags.length
    )
      errors.push(name + ' 标签不能重复、包含井号或超过 30 字')
  }
  return [...new Set(errors)]
}
