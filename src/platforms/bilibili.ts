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
  type Adapter,
  type Editor,
} from './tools.ts'
import { postText, biliCategories, biliDeclarations } from '../shared.ts'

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
const dynamic =
  '.bili-rich-textarea__inner[contenteditable=true],.dyn-editor__content[contenteditable=true],.bili-dyn-publishing [contenteditable=true]'
export const bilibili: Adapter = {
  url: 'https://member.bilibili.com/platform/upload/video/frame',
  otherUrl: (k) => (k === 'video' ? bilibili.url : 'https://t.bilibili.com/'),
  ready:
    'iframe[src*="upload"],input[type=file][accept*="video"],input[type=file][accept*="mp4"],.upload-btn,' +
    dynamic,
  async prepare(p, d, files) {
    if (d.kind !== 'video') {
      await write(p, dynamic, postText(d))
      if (files.length) {
        if (!(await p.locator('input[type=file][accept*="image"]').count()))
          await click(
            visible(p, '.bili-dyn-publishing__image,.bili-dyn-publishing__action.image,[title="图片"]'),
            '动态图片',
          )
        await upload(p, files, 'photo')
        await photos(
          p,
          '.bili-dyn-publishing__pictures img,.bili-dyn-publishing__pic img,.bili-dyn-publishing__preview img',
          files.length,
        )
      }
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
      await click(cover, '第 ' + index + ' 张系统推荐视频帧', 90000)
      await wait(visible(frame, '.cover-main .cover-img'), '已设置的 B 站封面', 30000)
    }
    await declareVideo(frame, d.biliDeclaration)
    if (d.biliCategory) await chooseBiliCategory(frame, d.biliCategory)
    const tag = await wait(
      visible(frame, 'input[placeholder*="标签"],input[placeholder*="回车"],.tag-input-wrp input'),
      '视频标签',
    )
    for (const t of d.tags) {
      await tag.fill(t)
      await tag.press('Enter')
    }
    await write(
      frame,
      '.ql-editor[contenteditable=true],.desc-container [contenteditable=true],textarea[placeholder*="简介"],.desc-textarea',
      d.body,
    )
    return button(frame, /^(立即投稿|提交稿件)$/)
  },
  success: /^\/platform\/upload\/video\/success/,
}
