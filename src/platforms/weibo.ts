import { type PlatformModule, postText } from './definition.ts'
import { button, click, exact, upload, write, StepError, sleep } from './tools.ts'
import type { Page } from 'playwright-core'

const editor =
  'textarea[placeholder*="新鲜事"],textarea[class*="Form_input"],.woo-box-flex textarea[placeholder*="分享"]'

// The feed, timer icon and photo picker also render .woo-picture-img. Only the
// composer's photo tiles change from a local preview to a remote thumbnail.
const tiles = (p: Page) =>
  p.locator('[class*="_picbed_"] img, .picList img, [class*="_picList_"] img').filter({ visible: true })

export async function waitWeiboPhotos(p: Page, count: number, timeout = 90000) {
  const until = Date.now() + timeout
  let readySince = 0
  while (Date.now() < until) {
    if (await exact(p, /^(?:图片|素材)?上传失败.*$/).isVisible())
      throw new StepError('微博图片上传失败，未发送')
    const ready = await tiles(p).evaluateAll((images, expected) => {
      const own = images.filter((el) => !el.closest('article'))
      return (
        own.length === expected &&
        own.every(
          (el) =>
            el instanceof HTMLImageElement &&
            el.complete &&
            el.naturalWidth > 0 &&
            /^https:\/\//i.test(el.currentSrc || el.src) &&
            !el.closest('[aria-busy="true"],[class*="_loading_"],[class*="_uploading_"]'),
        )
      )
    }, count)
    if (!ready || (await exact(p, /^(?:图片|素材)?(?:正在)?上传中.*$/).isVisible())) readySince = 0
    else if (!readySince) readySince = Date.now()
    else if (Date.now() - readySince >= 600) return
    await sleep(200)
  }
  throw new StepError('微博未确认全部图片上传完成，未发送')
}
export const weibo: PlatformModule = {
  name: '微博',
  icon: 'weibo.ico',
  group: 'community',
  formats: {
    photo: { style: '短句传达一个重点，可以用自然提问邀请讨论，避免堆叠标签。' },
    post: { style: '短句传达一个重点，可以用自然提问邀请讨论，避免堆叠标签。' },
  },
  url: 'https://weibo.com/',
  ready: editor,
  loginButton: /^登\s*录(?:\/注册)?$/,
  async prepare(p, d, files) {
    await write(p, editor, postText(d))
    if (files.length) {
      if (!(await p.locator('input[type=file][accept*="image"]').count()))
        await click(exact(p, '图片'), '图片上传')
      if (await tiles(p).evaluateAll((els) => els.some((el) => !el.closest('article'))))
        throw new StepError('微博编辑区已有配图，请清空后再投稿')
      await upload(p, files, 'photo')
      await waitWeiboPhotos(p, files.length)
    }
    return button(p, /^发\s*送$/)
  },
}
