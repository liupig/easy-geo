import { catalog, kinds } from '../src/catalog.ts'
import { type Network, formats, formatName, useBrowser, webSupported } from '../src/direct/catalog.ts'
import {
  directRequirements,
  regularRequirements,
  type Requirements,
} from '../src/publish-requirements.ts'
import { evidence, inspected } from '../src/publish-evidence.ts'
import { writeFileSync } from 'node:fs'
const lines = [
  '# 各平台投稿参数与核对计划',
  '',
  '最近核对日期为 ' +
    inspected +
    '。范围覆盖工作台的 ' +
    catalog.filter((p) => p.region === 'cn').length +
    ' 个国内平台和 ' +
    catalog.filter((p) => p.region === 'global').length +
    ' 个海外平台。接口说明与实投记录分别核对。',
  '',
  '下面列的是 Easy GEO 当前表单和本机校验的要求。官方接口、网页与 Buffer 分开列出。字段是否能在官网填写、是否被账号权限允许、是否已有真实回执，分别核对。看到编辑页只证明入口及部分字段可见。',
  '',
  '在 [投稿参数](http://127.0.0.1:17321/#requirements/douyin) 中查看字段选项，在 [支持与验收](http://127.0.0.1:17321/#support) 中查看当前工作区的实投记录。',
  '',
  '## 实施顺序',
  '',
  '1. 先核实身份和发布方式。按平台、账号和内容类型生成目标。需要手动确认的官网通道在仅后台模式中停止，禁止自动切换到同平台其他账号或第三方通道。',
  '2. 检查素材。对视频分别验证时长、方向、容量和封面。图文按选择顺序上传，文章按 Markdown 的段落位置插图。缺图、数量不符、素材无法读取时阻止提交。',
  '3. 按账号读取开放选项。优先补齐待登录的表单，再核对上传后才出现的分区、版权、声明、原创、受众、封面、互动和定时设置。需要本人表态的字段使用已保存的明确选择。未接入的网页设置不承诺自动生效。',
  '4. 在独立测试身份上逐个核对编辑器填写、附件次序与最终回执。非公开草稿和已提交分开记录。未得到确定结果的任务先查原作品，不自动补发。',
  '5. 每次更新适配器，重跑离线表单、账号隔离和无窗口回归，更新对应的来源与核对日期。',
  '',
  '## 执行方式',
  '',
  '国内官网自动上传、国内试填、官方 API、Buffer 及 Substack Notes 直提在后台执行。公众号只保存草稿。抖音要求本人扫码时，工作台临时显示官网画面。海外的官网辅助填写需要用户在官方编辑器完成最后一步。X 网页直接提交限单稿明确确认，仍需桌面浏览器。',
  '',
  '## 逐个平台核对',
  '',
]
function row(name: string, s: Requirements) {
  lines.push('**' + name + '**', '', '- 素材为' + s.media + '。')
  if (s.required.length) lines.push('- 必填项包括' + s.required.join('、') + '。')
  if (s.optional.length) lines.push('- 可选项包括' + s.optional.join('、') + '。')
  if (s.limits.length) lines.push('- 本机校验包括' + s.limits.join('，') + '。')
  if (s.review.length) lines.push('- 需另行核对' + s.review.join('、') + '。')
  lines.push('')
}
for (const p of catalog) {
  const a = evidence[p.id]
  lines.push(
    '### ' + p.name,
    '',
    '[' +
      { editor: '已查看创作页', reference: '官方资料', entry: '入口待登录或进一步核实' }[a.level] +
      '](' +
      a.source +
      ') · ' +
      a.note,
    '',
  )
  if (p.provider === 'buffer') {
    const n = p.id as Network
    for (const f of formats[n]) {
      if (webSupported(n)) row('网页直连 · ' + formatName(n, f), directRequirements(n, f, true))
      if (!useBrowser(n, f)) row('官方 API · ' + formatName(n, f), directRequirements(n, f, false))
    }
  }
  for (const k of p.kinds)
    if (p.id !== 'youtube' || k === 'video')
      row(
        (p.provider === 'articleApi'
          ? '文章 API'
          : p.provider === 'buffer'
            ? 'Buffer'
            : p.modes[k] === 'draft'
              ? '存入草稿'
              : '国内官网') +
          ' · ' +
          kinds[k],
        regularRequirements(p.id, k),
      )
}
writeFileSync('docs/publish-requirements.md', lines.join('\n'))
