import type { Page } from 'playwright-core'
import type { PlatformModule } from './definition.ts'
import {
  button,
  click,
  confirmDialog,
  exact,
  StepError,
  titleFields,
  upload,
  visible,
  wait,
  write,
  uploaded,
} from './tools.ts'
import { articleCheckbox, fillArticle } from './article.ts'
import { inlineIds } from '../workspace/format.ts'

const base = 'https://baijiahao.baidu.com/builder/rc/edit?type='
const title =
  '[class*="titleInput"] [contenteditable=true],div[class*="contentEditable"][contenteditable=true],' +
  titleFields
const videoInput = 'input[type=file][accept*="video" i],input[type=file][accept*="mp4" i]'
const iframe = 'iframe[id^=ueditor_],.edui-editor iframe,iframe[title*="编辑器"]'
const body =
  '.ProseMirror[contenteditable=true],.edui-body-container[contenteditable=true],.ql-editor[contenteditable=true]'
async function insertImage(p: Page, file: string) {
  await click(p.locator('.edui-for-insertimage:visible'), '插入正文图片')
  const modal = p.locator('.cheetah-modal:visible').filter({ hasText: '本地图片' })
  const picker = modal.locator('input[type=file][accept*="image" i]')
  await picker.waitFor({ state: 'attached', timeout: 10000 })
  if ((await picker.count()) !== 1 || (await picker.evaluate((n: HTMLInputElement) => n.files?.length)))
    throw new StepError('百家号图片选择框不唯一或已有附件')
  await picker.setInputFiles(file)
  await wait(modal.getByText(/(?:^|\D)1\s*张上传成功/).first(), '百家号本地图片上传成功', 45000)
  await click(modal.getByRole('button', { name: /^确\s*认$/ }), '插入图片')
  await modal.waitFor({ state: 'hidden', timeout: 10000 })
}
async function setArticleCover(p: Page, file: string) {
  const opener = p.getByText('选择封面', { exact: true }).filter({ visible: true })
  await click(opener, '百家号单图封面')
  const modal = p.locator('.cheetah-modal:visible').filter({ hasText: '本地上传' })
  const input = modal.locator('input[type=file][accept*="image" i]')
  await input.waitFor({ state: 'attached', timeout: 10000 })
  if ((await input.count()) !== 1 || (await input.evaluate((n: HTMLInputElement) => n.files?.length)))
    throw new StepError('百家号封面上传框不唯一或已有附件')
  await input.setInputFiles(file)
  await wait(modal.locator('canvas:visible').first(), '单图封面裁剪预览', 30000)
  const confirm = modal.getByRole('button', { name: /^确\s*定\s*[(（]1[)）]$/ })
  await click(confirm, '确定单图封面', 30000)
  await modal.waitFor({ state: 'hidden', timeout: 20000 })
  await wait(p.locator('[class*="-coverWrapper"] img[class*="-coverImg"]:visible'), '百家号单图封面回显')
}
async function setCover(p: Page, file: string) {
  const previews = p.locator('[data-testid=cover-preview]:visible')
  const landscape = await previews.evaluateAll((items) =>
    items.flatMap((item, i) => (item.clientWidth > item.clientHeight ? [i] : [])),
  )
  if (landscape.length > 1) throw new StepError('无法确认唯一的横版封面')
  const current = landscape.length === 1
  const opener = current
    ? previews.nth(landscape[0])
    : visible(p, '[data-testid=select-cover],:text-is("选择封面")')
  await click(opener, '选择横版封面')
  const modal = await wait(visible(p, '.cheetah-modal,[role=dialog],.ant-modal'), '封面编辑器')
  if (current) await wait(modal.getByText(/横版封面预览/).first(), '横版封面预览')
  const previous = await modal
    .locator('img')
    .evaluateAll((nodes) => nodes.map((n) => (n as HTMLImageElement).src))
  const input = modal
    .locator(
      'input[type=file][accept*="image" i],input[type=file][accept*="jpg" i],input[type=file][accept*="png" i]',
    )
    .first()
  if (await input.count()) await input.setInputFiles(file)
  else {
    const [chooser] = await Promise.all([
      p.waitForEvent('filechooser', { timeout: 8000 }),
      click(modal.getByText('上传', { exact: true }).first(), '上传封面'),
    ])
    await chooser.setFiles(file)
  }
  if (current) {
    await modal
      .page()
      .waitForFunction(
        (before) =>
          Array.from(document.querySelectorAll<HTMLImageElement>('.cheetah-modal img')).some(
            (img) => img.complete && img.naturalWidth > 0 && !before.includes(img.src),
          ),
        previous,
        { timeout: 30000 },
      )
  } else
    await wait(
      modal.locator('img[src],canvas,.cropper-container').filter({ visible: true }).first(),
      '封面预览',
      30000,
    )
  await click(modal.getByRole('button', { name: /^(确定|确认|完成)$/ }).last(), '确认封面')
  await modal.waitFor({ state: 'hidden', timeout: 20000 })
}
export const baijiahao: PlatformModule = {
  name: '百家号',
  icon: 'baijiahao.ico',
  group: 'media',
  formats: {
    article: {
      titleMax: 64,
      cover: 'optional',
      extra: [
        {
          key: 'articleAi',
          label: 'AI 创作声明',
          type: 'choice',
          owner: 'setting',
          choices: ['采用AI生成内容'],
        },
      ],
      style: '标题突出可检索的主题和要解决的问题，正文给出明确依据和步骤。',
      unmanaged: ['三图封面', '其他创作声明'],
    },
    video: {
      titleMax: 64,
      bodyMax: 0,
      tags: 'none',
      cover: 'required',
      style: '用一句话点出视频主题和亮点，仅生成标题。',
      unmanaged: ['简介与话题', '创作声明', '合集'],
    },
  },
  url: base + 'news',
  manageUrl: 'https://baijiahao.baidu.com/builder/rc/content',
  otherUrl: (k) => base + (k === 'video' ? 'videoV2' : 'news'),
  ready: title + ',' + videoInput,
  async prepare(p, d, files) {
    if (d.kind === 'video') {
      if (files.length !== 2) throw new StepError('百家号视频需要横版封面')
      await upload(p, [files[0]], 'video')
      await uploaded(p, /^((视频)?上传(成功|完成)|更换视频|(上传中\s*)?100(\.0+)?%)$/)
      const description = visible(p, 'div[class*="contentEditable"][contenteditable=true]')
      if (await description.isVisible()) {
        await description.fill(d.title)
        if ((await description.innerText()).trim() !== d.title)
          throw new StepError('百家号视频作品描述与原稿不一致')
      } else await write(p, title, d.title)
      await setCover(p, files[1])
    } else {
      // A picture can be used both as cover and inline, and the driver deduplicates files.
      const images = inlineIds(d.body)
      const ids = [...new Set([...(d.cover ? [d.cover] : []), ...images])]
      if (ids.length !== files.length) throw new StepError('百家号封面或正文图片缺失')
      const articleFiles = images.map((id) => files[ids.indexOf(id)])
      const holder = visible(p, iframe)
      await wait(holder.or(visible(p, body)).first(), '百家号正文编辑器')
      if (await holder.isVisible()) {
        const f = await (await holder.elementHandle())?.contentFrame()
        if (!f || (await f.evaluate(() => self.origin)) !== 'https://baijiahao.baidu.com')
          throw new StepError('无法确认百家号正文编辑器')
        await fillArticle(p, d, title, 'body[contenteditable=true]', f, articleFiles, (file) =>
          insertImage(p, file),
        )
      } else await fillArticle(p, d, title, body, p, articleFiles)
      const none = exact(p, /^(无封面|无图)$/)
      if (d.cover) await setArticleCover(p, files[0])
      else if (await none.isVisible()) await click(none, '无图封面')
      else if (!images.length && (await exact(p, '选择封面').isVisible()))
        throw new StepError('百家号当前需要单图封面，请在独立稿中选择封面')
      await articleCheckbox(p, '自动生成播客', false)
      if (d.articleAi === '采用AI生成内容') await articleCheckbox(p, '采用AI生成内容', true)
    }
    const submit = visible(p, '[data-testid=publish-btn]')
    return (await submit.isVisible()) ? submit : button(p, /^(发\s*布|立即发布|提交发布)$/)
  },
  afterClick: (p) => confirmDialog(p, /^(确认发布|确定发布)$/),
}
