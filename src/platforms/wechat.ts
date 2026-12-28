import type { PlatformModule } from './definition.ts'
import { button, StepError, visible, wait } from './tools.ts'
import { fillArticle } from './article.ts'

const title = '#title, .title-editor__input .ProseMirror[contenteditable=true]'
const body =
  '#ueditor_0 [contenteditable=true], #edui1_iframeholder .ProseMirror, .ProseMirror[contenteditable=true]:not(.title-editor__input *,#title,#title *,[class*=summary] *)'
const home = 'https://mp.weixin.qq.com/'
export const wechat: PlatformModule = {
  name: '微信公众号',
  icon: 'wechat.png',
  group: 'media',
  formats: {
    article: {
      mode: 'draft',
      titleMax: 64,
      style: '为订阅读者写清主题与阅读价值，正文分段，保留事实和出处。仅存入公众号草稿箱。',
      unmanaged: ['封面与排版', '作者和原创声明', '发表与群发'],
    },
  },
  url: home,
  ready:
    title +
    ',.weui-desktop-account,.weui-desktop-account__info,.new-creation__menu,.weui-desktop-menu__item:has-text("草稿箱"),a[href*="appmsg_edit"]',
  loginGate: 'iframe[src*="mpqrconnect"],.login__type__container',
  draftSuccess:
    /^\s*(?:已保存至草稿箱|保存草稿成功|草稿保存成功|已保存为草稿|保存成功|已保存到草稿箱)[！!。]?\s*$/,
  async prepare(p, d, files) {
    if (!(await visible(p, title).isVisible())) {
      const token = new URL(p.url()).searchParams.get('token')
      if (!token || !/^\d+$/.test(token))
        throw new StepError('未进入公众号管理首页，请确认登录的账号类型')
      const url = new URL('cgi-bin/appmsg', home)
      url.search = new URLSearchParams({
        t: 'media/appmsg_edit_v2',
        action: 'edit',
        isNew: '1',
        type: '10',
        token,
        lang: 'zh_CN',
      }).toString()
      await p.goto(url.href, { waitUntil: 'domcontentloaded' })
    }
    await wait(visible(p, title), '公众号新建图文')
    if (new URL(p.url()).origin !== new URL(home).origin) throw new StepError('未打开公众号编辑器')
    await fillArticle(p, d, title, body, p, files)
    return button(p, /^(保存为草稿|保存草稿|保存到草稿箱)$/, '保存公众号草稿')
  },
}
