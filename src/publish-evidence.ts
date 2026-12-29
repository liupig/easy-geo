import type { Platform } from './catalog.ts'
// Evidence describes only what the check could observe. Limits and required flags
// below belong to Easy GEO's selected publishing route, not every native client.
type Evidence = { source: string; level: 'editor' | 'reference' | 'entry'; note: string }
const editor = (source: string, note: string): Evidence => ({ source, note, level: 'editor' })
const ref = (source: string, note: string): Evidence => ({ source, note, level: 'reference' })
const entry = (source: string, note: string): Evidence => ({ source, note, level: 'entry' })
export const inspected = '2026-12-28'
export const evidence: Record<Platform, Evidence> = {
  devto: ref(
    'https://developers.forem.com/api/v1',
    '使用 DEV API Key，最多四个标签。跨站转载可标记原文，AI 辅助稿需披露并遵守社区规范。',
  ),
  github: ref(
    'https://docs.github.com/en/rest/repos/contents',
    '连接指定仓库和分支。只新增 docs/articles 下的 Markdown 文件，不替换已有文档。',
  ),
  wordpress: ref(
    'https://developer.wordpress.org/rest-api/reference/posts/',
    '自托管 WordPress REST API，使用 HTTPS 和应用程序密码，账号需有发布权限。',
  ),
  qiita: ref(
    'https://qiita.com/api/v2/docs',
    '访问令牌需包含 read_qiita 和 write_qiita。正文使用 Markdown，提供 1 至 5 个标签。',
  ),
  douyin: editor(
    'https://creator.douyin.com/creator-micro/content/upload',
    '看到了视频文件入口。上传后再核对封面、声明和定时选项。',
  ),
  xiaohongshu: editor(
    'https://creator.xiaohongshu.com/publish/publish?source=official',
    '看到了视频、图文两个上传入口和草稿箱。图文顺序与发布范围需要在对应编辑器核对。',
  ),
  bilibili: editor(
    'https://member.bilibili.com/platform/upload/video/frame',
    '视频上传和动态是两个入口。动态页可见标题、图片和话题，视频需另核对分区与声明。',
  ),
  kuaishou: ref(
    'https://open.kuaishou.com/platform/openApi?group=GROUP_OPEN_PLATFORM&menu=20',
    '官方接口有视频凭据、封面与描述。网页出现登录提示，网页与 API 的要求分开处理。',
  ),
  weibo: editor('https://weibo.com/', '编辑区可见图片、话题和声明。上传后需要逐张等到远端预览可用。'),
  csdn: editor(
    'https://editor.csdn.net/md/',
    '可见标题、摘要、可见范围和图片入口。发布设置要区分文章类型与创作声明。',
  ),
  juejin: editor(
    'https://juejin.cn/editor/drafts/new?v=2',
    '可见标题、正文和草稿箱。分类、标签和摘要在发布步骤核对。',
  ),
  zhihu: editor(
    'https://zhuanlan.zhihu.com/write',
    '可见标题、正文、图片、封面、定时和发布设置。正文插图与封面分别处理。',
  ),
  toutiao: editor(
    'https://mp.toutiao.com/profile_v4/graphic/publish',
    '可见标题、正文、封面、作品声明、合集和定时发布。',
  ),
  cnblogs: entry(
    'https://i.cnblogs.com/posts/edit',
    '进入登录页。还需在随笔编辑器核对分类、标签、摘要与发布范围。',
  ),
  channels: entry(
    'https://channels.weixin.qq.com/platform/post/create',
    '入口未完整显示表单。短标题单独检查字符，不能使用间隔号「·」。',
  ),
  wechat: entry(
    'https://mp.weixin.qq.com/',
    '显示扫码登录。当前只送到草稿箱，需另外核对封面、作者、原创声明及群发设置。',
  ),
  baijiahao: editor(
    'https://baijiahao.baidu.com/builder/rc/edit?type=news',
    '图文页可见封面、创作声明与合集，部分内嵌区域未读到。视频页另有上传入口。',
  ),
  sohu: entry(
    'https://mp.sohu.com/mpfe/v4/contentManagement/news/addarticle?contentStatus=1',
    '显示登录页。需核对类别、封面与声明是否受账号权限影响。',
  ),
  netease: entry('https://mp.163.com/#/article-publish', '页面提示登录。需核对来源、原创和封面设置。'),
  penguin: entry(
    'https://om.qq.com/main/creation/article',
    '页面提示扫码登录。需核对封面、分类及自主声明。',
  ),
  jianshu: entry('https://www.jianshu.com/writer', '进入登录页。需要区分所属文集、直接发布和专题投稿。'),
  youtube: ref(
    'https://developers.google.com/youtube/v3/docs/videos',
    '视频身份绑定到频道。官方接口区分可见性、儿童受众、合成内容。社区帖走官网。',
  ),
  tiktok: ref(
    'https://developers.tiktok.com/docs/en/content-posting-api-get-started',
    '直发时按创作者权限读取时长、可见范围与互动选项。收件箱只传素材。',
  ),
  instagram: ref(
    'https://developers.facebook.com/docs/instagram-platform/content-publishing/',
    '官方接口面向专业账号，Stories 还受账号类型限制。轮播先创建各项素材。',
  ),
  facebook: ref(
    'https://developers.facebook.com/docs/pages-api/posts/',
    '主页帖子按主页身份发布。群组内容单独核对群组与可见范围。',
  ),
  x: ref(
    'https://docs.x.com/x-api/posts/create-post',
    '图片和视频先上传媒体。串帖逐段关联上一条，网页直发仅支持本人确认的单稿。',
  ),
  threads: ref(
    'https://developers.facebook.com/docs/threads/posts/',
    '官方接口区分文字、图片、视频和轮播，串帖需要回复目标。',
  ),
  linkedin: ref(
    'https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api',
    '先核对个人或组织身份。文档、图片和视频要关联上传后的媒体标识。',
  ),
  pinterest: ref(
    'https://developers.pinterest.com/docs/work-with-organic-content-and-users/create-boards-and-pins/',
    '需要目标画板和 Pin 素材。外链、描述、封面分别处理。',
  ),
  bluesky: ref(
    'https://docs.bsky.app/docs/tutorials/creating-a-post',
    '帖子包含文本和发帖时间。配图可写替代文本，回复要记录首帖和上一条。',
  ),
  mastodon: ref(
    'https://docs.joinmastodon.org/methods/statuses/',
    '实例决定长度和媒体能力。官方接口还支持可见范围、敏感内容与内容警告。',
  ),
  googlebusiness: ref(
    'https://developers.google.com/my-business/reference/rest/v4/accounts.locations.localPosts',
    '商家动态关联门店，活动和优惠还包含标题与起止时间。',
  ),
  substack: ref(
    'https://support.substack.com/hc/en-us/articles/14743550626580-Can-I-add-images-GIFs-or-video-to-a-Substack-note',
    'Notes 支持媒体附件。长文与邮件通讯属于其他入口。',
  ),
}
