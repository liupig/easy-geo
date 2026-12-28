import { type PlatformModule, withTags } from './definition.ts'
import {
  button,
  click,
  fill,
  titleFields,
  upload,
  uploaded,
  photos,
  wait,
  visible,
  write,
  StepError,
} from './tools.ts'
import type { Draft } from '../catalog.ts'
import type { Page, Locator } from 'playwright-core'

export async function chooseNoteType(p: Page, video: boolean) {
  const desired = video
    ? 'input[type=file][accept*="video"],input[type=file][accept*="mp4"]'
    : 'input[type=file][accept*="image"],input[type=file][accept*="jpg"]'
  const input = p.locator(desired).first()
  // The creator renders overlapping copies of each tab and a separate offscreen copy.
  if ((await input.count()) === 0) {
    const tabs = p
      .locator('.creator-tab')
      .filter({ hasText: video ? '上传视频' : '上传图文', visible: true })
    await wait(tabs.last(), '笔记类型')
    for (const tab of (await tabs.all()).reverse()) {
      const hit = await tab.evaluate((e) => {
        const r = e.getBoundingClientRect()
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        return top !== null && e.contains(top)
      })
      if (hit) {
        await click(tab, '笔记类型')
        break
      }
    }
  }
  try {
    await input.waitFor({ state: 'attached', timeout: 12000 })
  } catch {
    throw new StepError('小红书未切换到所选素材类型，已停止上传')
  }
}

export async function finishNote(p: Page, d: Draft, files: string[]) {
  if (d.kind === 'video') await uploaded(p, /^(重新上传|上传成功|上传完成)$/)
  else
    await photos(
      p,
      '.img-preview img, .image-item img, .upload-item img, .image-preview img, .swiper-slide img, .preview-item img, .img-list img, .img-item img, .img-preview-area img, .image-container img',
      files.length,
    )
  await wait(visible(p, titleFields), '笔记标题', 90000)
  const hint = p.getByRole('button', { name: '我知道了', exact: true })
  if (
    (await hint.count()) === 1 &&
    (await p.getByText('视频可以PK封面啦，快来试试吧', { exact: true }).isVisible())
  )
    await click(hint, '关闭封面提示')
  await fill(p, titleFields, d.title)
  await write(
    p,
    '.tiptap[contenteditable=true],.ql-editor[contenteditable=true], [contenteditable=true][data-placeholder*="正文"],.ProseMirror[contenteditable=true]',
    withTags(d),
  )
  // Topic suggestions overlay the fixed publish control until the editor loses focus.
  await visible(p, titleFields).click()
  await p.keyboard.press('Escape')
  const host = p.locator('xhs-publish-btn[is-publish="true"][submit-text="发布"]')
  if (await host.count()) {
    const enabled = p.locator(
      'xhs-publish-btn[is-publish="true"][submit-text="发布"][submit-disabled="false"][submit-loading="false"]',
    )
    return wait(enabled, '可用的笔记发布按钮', 60000)
  }
  return button(p, /^发\s*布$/)
}

// The closed web component contains two distinct buttons. Resolve the accessible
// “发布” button inside the live host bounds on both trial and actual submission.
export async function clickNoteSubmit(p: Page, target: Locator, trial: boolean) {
  if (!(await target.evaluate((e) => e.matches('xhs-publish-btn')))) {
    await target.click({ trial, timeout: 10000 })
    return
  }
  await target.scrollIntoViewIfNeeded()
  const box = await target.boundingBox()
  if (!box) throw new StepError('小红书发布组件不可见')
  const session = await p.context().newCDPSession(p)
  try {
    const { nodes } = await session.send('Accessibility.getFullAXTree')
    const hits: { x: number; y: number }[] = []
    for (const n of nodes) {
      if (n.ignored || n.role?.value !== 'button' || n.name?.value !== '发布' || !n.backendDOMNodeId)
        continue
      if (n.properties?.some((prop) => prop.name === 'disabled' && prop.value.value)) continue
      const { model } = await session.send('DOM.getBoxModel', { backendNodeId: n.backendDOMNodeId })
      const q = model.content
      const x = (q[0] + q[4]) / 2 - box.x,
        y = (q[1] + q[5]) / 2 - box.y
      if (x > 0 && y > 0 && x < box.width && y < box.height) hits.push({ x, y })
    }
    if (hits.length !== 1) throw new StepError('小红书发布按钮无法唯一定位，已停止')
    const position = hits[0]
    const clear = await target.evaluate((e, point) => {
      const r = e.getBoundingClientRect()
      return document.elementFromPoint(r.x + point.x, r.y + point.y) === e
    }, position)
    if (!clear) throw new StepError('小红书发布区域被遮挡，已停止')
    await target.click({ trial, position, timeout: 6000 })
  } finally {
    await session.detach().catch(() => {})
  }
}

export const xiaohongshu: PlatformModule = {
  name: '小红书',
  icon: 'xiaohongshu.ico',
  group: 'community',
  formats: {
    video: {
      style:
        '标题从画面细节或实用亮点切入，像给朋友的推荐。正文两小段，用具体细节开头，不编造个人经历。',
      textLimit: 1000,
      unmanaged: ['原创及内容类型声明', 'PK 封面', '章节与合集', '关联活动', '可见范围与定时发布'],
      titleMax: 20,
      bodyMax: 1000,
    },
    photo: {
      style:
        '标题从画面细节或实用亮点切入，像给朋友的推荐。正文两小段，用具体细节开头，不编造个人经历。',
      textLimit: 1000,
      unmanaged: ['原创及内容类型声明', 'PK 封面', '章节与合集', '关联活动', '可见范围与定时发布'],
      titleMax: 20,
      bodyMax: 1000,
    },
  },
  url: 'https://creator.xiaohongshu.com/publish/publish?source=official',
  ready: '.creator-tab,input.upload-input[type=file], input[type=file][accept*="video"]',
  async prepare(p, d, files) {
    const video = d.kind === 'video'
    await chooseNoteType(p, video)
    await upload(p, files, video ? 'video' : 'photo')
    return finishNote(p, d, files)
  },
  clickSubmit: clickNoteSubmit,
  success: /^\/publish\/(?:success|publish-success)/,
}
