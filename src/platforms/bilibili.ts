import type { Page } from 'playwright-core'
import { type PlatformModule, declarationDefaults, postText } from './definition.ts'
import {
  button,
  click,
  exact,
  fill,
  upload,
  uploaded,
  photos,
  visible,
  wait,
  write,
  StepError,
  type Editor,
} from './tools.ts'
import { addBiliTags } from './videoChecks.ts'

export async function chooseBiliCategory(frame: Editor, category: string) {
  if (!biliCategories.some((x) => x === category)) throw new StepError('B 站分区无效')
  const current = visible(frame, '.select-controller .select-item-cont')
  if ((await (await wait(current, 'B 站分区')).innerText()).trim() === category) return
  await click(current, 'B 站分区')
  await click(visible(frame, '.drop-list-v2-item[title="' + category + '"]'), '分区「' + category + '」')
  await wait(
    frame.locator('.select-controller .select-item-cont').filter({ hasText: category }).first(),
    '已选分区',
  )
}

async function declareVideo(frame: Editor, choice: string | undefined) {
  if (!biliDeclarations.some((x) => x === choice) || !choice)
    throw new StepError('请在工作台选择 B 站创作声明')
  const field = visible(frame, 'input[placeholder*="创作声明"]')
  await click(field, 'B 站创作声明')
  const option = frame
    .locator('.bcc-select-option-list .bcc-option')
    .filter({ hasText: choice, visible: true })
  await click(option, '创作声明「' + choice + '」')
  await option.waitFor({ state: 'hidden', timeout: 5000 })
  const shown = await field.evaluate(
    (e) => (e as HTMLInputElement).value + ' ' + (e.closest('.bcc-select')?.textContent ?? ''),
  )
  if (!shown.includes(choice) && !(await exact(frame, choice).isVisible()))
    throw new StepError('B 站创作声明未成功选择')
}
const uploadUrl = 'https://member.bilibili.com/platform/upload/video/frame'
const dynamic =
  '.bili-rich-textarea__inner[contenteditable=true],.dyn-editor__content[contenteditable=true],.bili-dyn-publishing [contenteditable=true]'
const gallery = '.bili-dyn-publishing .bili-pics-uploader__item'
const thumbnails =
  '.bili-dyn-publishing__pictures img,.bili-dyn-publishing__pic img,.bili-dyn-publishing__preview img'

async function attachDynamicImages(p: Page, files: string[]) {
  const tool = p.locator('.bili-dyn-publishing .bili-dyn-publishing__tools__item.pic:visible')
  if (!(await tool.count())) {
    if (!(await p.locator('input[type=file][accept*="image"]').count()))
      await click(
        visible(p, '.bili-dyn-publishing__image,.bili-dyn-publishing__action.image,[title="图片"]'),
        '动态图片',
      )
    await upload(p, files, 'photo')
    return photos(p, thumbnails, files.length)
  }
  // The current composer opens a transient picker and renders background
  // thumbnails before the uploads finish. Wait for each tile's success flag.
  const [chooser] = await Promise.all([
    p.waitForEvent('filechooser', { timeout: 10000 }).catch(() => undefined),
    click(tool, '动态图片'),
  ])
  if (!chooser || (files.length > 1 && !chooser.isMultiple()))
    throw new StepError('未找到支持所选图片数量的 B 站动态上传控件')
  await chooser.setFiles(files)
  const tiles = p.locator(gallery).filter({ visible: true })
  const until = Date.now() + 90000
  while (Date.now() < until) {
    const states = await tiles.evaluateAll((nodes) =>
      nodes.map((n) => ({
        ok:
          n.classList.contains('success') && !!n.querySelector('.bili-pics-uploader-item-preview__pic'),
        failed: n.matches('.error,.failed,.fail'),
      })),
    )
    if (states.length > files.length || states.some((s) => s.failed))
      throw new StepError('B 站动态配图数量异常或上传失败')
    if (states.length === files.length && states.every((s) => s.ok)) return
    await p.waitForTimeout(350)
  }
  throw new StepError('B 站未确认全部动态配图上传成功')
}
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
export const bilibili: PlatformModule = {
  name: '哔哩哔哩',
  icon: 'bilibili.ico',
  group: 'video',
  formats: {
    video: {
      style:
        '标题突出体裁、作品名和主题，简介写已知的作品信息。标签兼顾主题与风格。标题格式为【体裁】《作品名》｜内容亮点，没有作品名则不加书名号。简介最多三句话。',
      unmanaged: [
        '添加分 P',
        '转载来源及授权声明',
        '参与话题活动',
        '定时发布',
        '加入合集',
        '商业推广',
        '视频元素及互动管理',
      ],
      titleMax: 80,
      bodyMax: 2000,
      bodyLabel: '视频简介',
      tags: 'required',
      maxTags: 10,
      extra: [
        {
          key: 'biliCategory',
          label: '分区',
          formLabel: 'B 站分区',
          placeholder: '使用平台推荐分区',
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
          formLabel: 'B 站创作声明',
          defaultValue: declarationDefaults.biliDeclaration,
          type: 'choice',
          owner: 'user',
          required: true,
          choices: biliDeclarations,
          hint: '默认内容无需标注。单篇可用顶层 biliDeclaration 覆盖，暂不支持转载稿。',
        },
      ],
    },
    photo: { style: '简洁的社区动态，用一个场景或细节与读者交流。' },
    post: { style: '简洁的社区动态，用一个场景或细节与读者交流。' },
  },
  url: uploadUrl,
  otherUrl: (k) => (k === 'video' ? uploadUrl : 'https://t.bilibili.com/'),
  ready:
    'iframe[src*="upload"],input[type=file][accept*="video"],input[type=file][accept*="mp4"],.upload-btn,' +
    dynamic,
  async prepare(p, d, files) {
    if (d.kind !== 'video') {
      const editor = await wait(visible(p, dynamic), 'B 站动态编辑器')
      if (
        (await editor.innerText()).replace(/[\s\u200b\ufeff]/g, '') ||
        (await p
          .locator(gallery + ',' + thumbnails)
          .filter({ visible: true })
          .count())
      )
        throw new StepError('B 站动态已有文字或配图，已停止以免覆盖原稿')
      await write(p, dynamic, postText(d))
      if (files.length) await attachDynamicImages(p, files)
      return button(p, /^(发布|发布动态)$/)
    }
    let frame: Editor = p
    const iframe = visible(p, 'iframe[src*="upload"]')
    if (await iframe.isVisible()) {
      const f = await (await iframe.elementHandle())?.contentFrame()
      if (!f || !f.url().startsWith('https://member.bilibili.com/'))
        throw new StepError('无法进入投稿编辑器')
      frame = f
    }
    await upload(frame, files, 'video')
    await uploaded(frame, /^(上传完成|上传成功|重新上传|更换视频|上传完毕|上传成功！)$/)
    await fill(
      frame,
      'input[placeholder*="标题"],.video-title input, .video-info-title input, .title-container input',
      d.title,
    )
    if (d.biliCover || (await visible(frame, '.cover-main .cover-empty').isVisible())) {
      const index = d.biliCover ?? 1
      const cover = frame
        .locator('.cover-recommend-list .img-item-cover')
        .filter({ visible: true })
        .nth(index - 1)
      const selected = visible(frame, '.cover-main .cover-img')
      // The first frame is selected asynchronously as recommendations arrive.
      // Clicking it a second time clears the cover in the current uploader.
      await wait(cover, '第 ' + index + ' 张系统推荐视频帧', 90000)
      if (index === 1) await selected.waitFor({ state: 'visible', timeout: 2500 }).catch(() => {})
      if (index !== 1 || !(await selected.isVisible()))
        await click(cover, '第 ' + index + ' 张系统推荐视频帧')
      await wait(selected, '已设置的 B 站封面', 30000)
    }
    await declareVideo(frame, d.biliDeclaration || declarationDefaults.biliDeclaration)
    if (d.biliCategory) await chooseBiliCategory(frame, d.biliCategory)
    const tag = await wait(
      visible(frame, 'input[placeholder*="标签"],input[placeholder*="回车"],.tag-input-wrp input'),
      '视频标签',
    )
    await addBiliTags(tag, d.tags)
    await write(
      frame,
      '.ql-editor[contenteditable=true],.desc-container [contenteditable=true],textarea[placeholder*="简介"],.desc-textarea',
      d.body,
    )
    return button(frame, /^(立即投稿|提交稿件)$/)
  },
  success: /^\/platform\/upload\/video\/success/,
}
