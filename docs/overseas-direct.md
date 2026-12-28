# 海外自主分发范围与验收

本文保留开发前的调研与对照基线。当前实现、授权方式和验收边界见[海外直连操作说明](overseas-login.md)，投稿范围见[用户提供的平台清单](overseas-content.md)。

核对日期为 2026 年 12 月 27 日。以 [Buffer 支持渠道](https://support.buffer.com/en-us/articles/supported-channels-LM3P7Y4zsp)、[创建帖子接口](https://developers.buffer.com/guides/posts-and-scheduling.html) 和 [各平台投稿要求](https://developers.buffer.com/guides/character-limits.html) 为准。

**12 个外部平台，16 类发布目标。** 其中 11 类仅自动、3 类可选自动或提醒、2 类仅提醒。分类沿用 Buffer 的账号分组。商业号和创作者号合并计为 Instagram 专业账号，公司页和展示页合并计为 LinkedIn 主页。同一个平台可能有多种发布身份。

[每日限额表](https://support.buffer.com/en-us/articles/daily-posting-limits-kJ0JtpsdvD)多列了 Start Page，旧表标为不限量。它是 Buffer 自营链接主页，2026 年 11 月 4 日已停止新建，现已关闭编辑、发布与排期。未迁移页面将从 2027 年 2 月 2 日起下线。[停用公告](https://buffer.com/resources/retiring-start-page/)和[迁移说明](https://support.buffer.com/en-us/articles/moving-your-start-page-out-of-buffer-StX4z9Rxwi)优先于旧表。本项目不把它计入外部分发目标。

原有 [Easy GEO 注册表](../src/platforms/index.ts)包含 12 个平台和 30 种平台与稿件类型组合，经 [Buffer 客户端](../src/buffer.ts)发布，已做[模拟接口测试](../test/overseas.test.ts)。这条路径只请求自动发布，过滤了 Facebook 群组和 Instagram 个人账号。下文“项目现状”均指该路径。新增[海外直连](../src/direct/catalog.ts)有 43 种投稿选项，已做[本地模拟测试](../test/direct.test.ts)。**11 个平台查到了官方投稿接口，具体授权和可用性仍要按应用、账号和内容类型分别验收。Substack Notes 使用独立浏览器操作官网编辑器。**

## 发布目标与限额

数字取自 [Buffer 每 24 小时的滚动限额](https://support.buffer.com/en-us/articles/daily-posting-limits-kJ0JtpsdvD)，只计算通过 Buffer 发出的内容。切换为自主分发时，应读取目标平台本身的规则和应用配额，不把此列写成统一限流值。Buffer 一栏中的“提醒”代表用户还需在原生应用中完成发布。

| 外部平台 | 账号与 Buffer 发布方式 | Buffer 条数 / 24 小时 | Easy GEO 的 Buffer 稿件类型 |
| --- | --- | --- | --- |
| [Facebook](https://support.buffer.com/articles/using-facebook-with-buffer-jY1AM9fz2G) | 公共主页（自动）、群组（仅提醒） | 35 | [动态、图文、视频](../src/platforms/facebook.ts) |
| [Instagram](https://support.buffer.com/articles/using-instagram-with-buffer-YSjg2dXFV8) | 商业号 / 创作者号（自动或提醒）、个人号（仅提醒） | 50，三类合计 | [视频、图文](../src/platforms/instagram.ts) |
| [X（Twitter）](https://support.buffer.com/articles/using-xtwitter-with-buffer-nA84XnWtuU) | 个人资料（自动） | 已认证 100，未认证 50 | [动态、图文、视频](../src/platforms/x.ts) |
| [LinkedIn](https://support.buffer.com/en-us/articles/using-linkedin-with-buffer-K7tRkGD3mH) | 个人资料（自动）、公司页 / 展示页（自动） | 50 | [动态、图文、视频](../src/platforms/linkedin.ts) |
| [Pinterest](https://support.buffer.com/articles/using-pinterest-with-buffer-PB6dp33lMG) | 商业号（自动）、个人号（自动） | Buffer 邮箱已验证 25，未验证 5 | [图文、视频](../src/platforms/pinterest.ts) |
| [TikTok](https://support.buffer.com/articles/using-tiktok-with-buffer-oGEroY9Of2) | TikTok 账号（自动或提醒） | 15 | [视频、图文](../src/platforms/tiktok.ts) |
| [Google Business Profile](https://support.buffer.com/en-us/articles/using-google-business-profiles-with-buffer-CWwIBEqMjj) | 已验证商家地点（自动） | 50 | [动态、图文](../src/platforms/googlebusiness.ts) |
| [YouTube Shorts](https://support.buffer.com/en-us/articles/using-youtube-shorts-with-buffer-Jl8iR6jIck) | YouTube 频道（自动或提醒） | 免费 1，付费 3（临时） | [视频](../src/platforms/youtube.ts) |
| [Mastodon](https://support.buffer.com/articles/using-mastodon-with-buffer-owHRCwpxsR) | 实例账号（自动） | 100 | [动态、图文、视频](../src/platforms/mastodon.ts) |
| [Threads](https://support.buffer.com/articles/using-threads-with-buffer-HN9ZUFnVZv) | Threads 个人资料（自动） | 250，串帖逐条计 | [动态、图文、视频](../src/platforms/threads.ts) |
| [Bluesky](https://support.buffer.com/articles/using-bluesky-with-buffer-7f6OcRnzIO) | Bluesky 账号（自动） | 100 | [动态、图文、视频](../src/platforms/bluesky.ts) |
| [Substack Notes](https://support.buffer.com/articles/using-substack-with-buffer-lDbUYyIq4R) | 作者账号（自动） | 100 | [动态、图文、视频](../src/platforms/substack.ts) |

- Instagram 的 50 条合计普通帖子、Reels 和 Stories。Pinterest 的邮箱验证指 Buffer 注册邮箱。X 的认证状态决定此表中的条数。
- Google 指 Google Business Profile 的营业地点。Substack 仅包含 Notes。YouTube 的临时配额只针对 Buffer 自动发布的 Shorts。
- [Buffer 的提醒机制](https://developers.buffer.com/guides/posts-and-scheduling.html#automatic-and-notification-publishing)可能在通知送达后就返回 `sent`。如果以后扩展提醒模式，必须同时检查投递方式和通知状态。

## 逐个平台开发和验收

下面按建议的开发顺序排列。第一批用于验证文字、图文和视频三种链路。第二批需要处理多种发布身份、权限或素材托管。第三批需要先确认费用、用途或开放资格。

### 第一批 · 先打通基础流程

#### YouTube Shorts · `youtube`

单条 Shorts，最长 3 分钟，方形或竖屏。提醒后用户自行发布的 Shorts 不占该临时配额。

- **项目现状**　代码已有 Shorts 与普通视频选项。帮助中心只确认 Shorts，API 枚举含 regularVideo，普通视频需独立实测。
- **自主接入**　通过 Google OAuth 选择频道，用 YouTube Data API 的 videos.insert 上传，分开校验标题、说明、受众及可见范围。按自己的 API 项目配额执行。
- **验收方法**　保存视频 ID，等待转码，核实频道和实际可见性。核对是否归类为 Shorts，普通视频另测。
- **官方依据**　[Buffer 的 YouTube Shorts 说明](https://support.buffer.com/en-us/articles/using-youtube-shorts-with-buffer-Jl8iR6jIck) · [YouTube videos.insert](https://developers.google.com/youtube/data/reference/rest/v3/videos/insert) · [Buffer 类型字段](https://developers.buffer.com/types/YoutubePostMetadataInput.html) · [临时限额](https://support.buffer.com/en-us/articles/temporary-youtube-shorts-limits-Ao73PFhXaG) · [Google 配额与审核](https://developers.google.com/youtube/data/guides/quota_and_compliance_audits)

#### Mastodon · `mastodon`

实例账号，可发文字、图片、视频、串帖。字数等限制按实例读取。

- **项目现状**　已处理实例字数上限，支持单帖。缺串帖、直接授权与实例级媒体预检。
- **自主接入**　按实例进行 OAuth 授权。先上传附件，再调用 POST /api/v1/statuses，用 Idempotency-Key 防重。同名用户在不同实例上分别绑定。
- **验收方法**　保存实例域名和状态 ID、URL。演练请求超时、重复提交及实例字符上限不同。
- **官方依据**　[Buffer 的 Mastodon 说明](https://support.buffer.com/articles/using-mastodon-with-buffer-owHRCwpxsR) · [Mastodon statuses](https://docs.joinmastodon.org/methods/statuses/)

#### Bluesky · `bluesky`

文字、图片、视频、串帖。Buffer 单条文案按 300 个字素簇校验。

- **项目现状**　已有文字、最多 4 图和单视频。缺串帖、可点击链接及提及的结构化标注。
- **自主接入**　以账号 DID 确认身份，向其 PDS 写入 app.bsky.feed.post 记录。先做文字和图片，再接视频处理与串帖引用。
- **验收方法**　保存返回的 at:// URI 和 CID。核实中文、表情、链接标注及回复的 root / parent 引用。
- **官方依据**　[Buffer 的 Bluesky 说明](https://support.buffer.com/articles/using-bluesky-with-buffer-7f6OcRnzIO) · [Bluesky 创建帖子](https://bsky.network/docs/tutorials/creating-a-post/) · [Bluesky OAuth](https://bsky.network/docs/oauth-client/)

### 第二批 · 按账号和权限扩展

#### Facebook · `facebook`

动态、图片、视频、Reels、Stories。群组只做提醒，个人主页不在 Buffer 范围内。

- **项目现状**　只实现了公共主页的普通帖子，缺 Reels、Stories 和群组提醒。
- **自主接入**　用 Facebook Login 选择可管理的主页并取得主页令牌，检查 pages_manage_posts 等相应权限。通过 Pages API 创建帖子，视频另走上传流程。群组只生成待办。
- **验收方法**　不同主页不能串号。保存主页 ID、帖子 ID，核实作者与链接。群组提醒不记为已发布。
- **官方依据**　[Buffer 的 Facebook 说明](https://support.buffer.com/articles/using-facebook-with-buffer-jY1AM9fz2G) · [Pages API](https://developers.facebook.com/documentation/pages-api/posts)

#### Instagram · `instagram`

图片、轮播、Reels 和 Stories。商业号与创作者号属于专业账号，个人账号仅提醒。

- **项目现状**　支持图文和单条 Reels，过滤个人账号。缺 Stories、提醒及按账号类型区分的能力校验。
- **自主接入**　专业账号走 Instagram Content Publishing，创建媒体容器并检查处理状态，再调用 media_publish。Stories 单独核对商业号权限。个人账号交给用户在客户端完成。
- **验收方法**　记录最终媒体 ID。覆盖媒体地址失效、轮播子项失败和个人号提醒，不能把容器 ID 当成作品 ID。
- **官方依据**　[Buffer 的 Instagram 说明](https://support.buffer.com/articles/using-instagram-with-buffer-YSjg2dXFV8) · [Instagram Content Publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing) · [Meta 账号限制](https://www.postman.com/meta/instagram/collection/6yqw8pt/instagram-api)

#### LinkedIn · `linkedin`

文字、图片、视频及独立文档附件。主页包括公司页和展示页，不含群组。

- **项目现状**　已有个人和组织的图文、视频、动态字段。缺文档附件及不同作者的权限预检。
- **自主接入**　Posts API 分开校验个人 w_member_social 和组织 w_organization_social。按 author URN 固定发布身份，先上传素材，再提交帖子。
- **验收方法**　同一登录用户切换个人和公司身份时核对作者 URN，保存帖子 URN。文档与其他附件互斥。
- **官方依据**　[Buffer 的 LinkedIn 说明](https://support.buffer.com/en-us/articles/using-linkedin-with-buffer-K7tRkGD3mH) · [LinkedIn Posts API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api)

#### Pinterest · `pinterest`

选择画板，发布单图或单视频 Pin，可带标题、说明和目标链接。

- **项目现状**　已有画板与媒体选择，缺目标链接。个人与商业账号的统计权限不同。
- **自主接入**　Pinterest API v5 先取可写画板，再用 POST /v5/pins 创建原创 Pin。逐类确认应用权限和画板归属，不能从 Buffer 的覆盖范围推断直连资格。
- **验收方法**　保存 Pin ID 与画板 ID，验证失权、目标链接、视频处理失败及个人号统计不可用。
- **官方依据**　[Buffer 的 Pinterest 说明](https://support.buffer.com/articles/using-pinterest-with-buffer-PB6dp33lMG) · [Pinterest Create Pin](https://developers.pinterest.com/docs/api/v5/pins-create/)

#### Google Business Profile · `googlebusiness`

面向已验证的营业地点发布最新动态、活动或优惠，可配单图。每家门店单独选择。

- **项目现状**　仅支持最新动态和单图，缺活动、优惠、起止时间与行动按钮。
- **自主接入**　先为 Google Cloud 项目申请 Business Profile API 访问权。用 OAuth 选择有权管理的地点，通过 localPosts.create 提交，时间按门店时区解释。
- **验收方法**　保存完整门店资源名和 localPost 资源名。验证多门店、结束早于开始、活动日期及无权限情况。
- **官方依据**　[Buffer 的 Google Business Profile 说明](https://support.buffer.com/en-us/articles/using-google-business-profiles-with-buffer-CWwIBEqMjj) · [Google 创建本地帖子](https://developers.google.com/my-business/content/posts-data) · [Google 接入申请](https://developers.google.com/my-business/content/prereqs)

#### Threads · `threads`

文字、图片、视频、轮播、话题与串帖。每段都要独立校验。

- **项目现状**　支持单条动态、图文和视频。缺话题字段、串帖和部分失败恢复。
- **自主接入**　申请 threads_basic 与 threads_content_publish。先创建容器，再调用 threads_publish。未获高级权限前，按测试用户范围联调。
- **验收方法**　保存最终帖子 ID，区分容器就绪与发布成功。逐段记录回复关系，失败后不重发首帖。
- **官方依据**　[Buffer 的 Threads 说明](https://support.buffer.com/articles/using-threads-with-buffer-HN9ZUFnVZv) · [Threads Posts](https://developers.facebook.com/documentation/threads/posts)

### 第三批 · 先核实开放条件

#### X（Twitter） · `x`

文字、图片、视频、串帖。认证状态与付费长文权限分别核对。

- **项目现状**　按普通账号 280 加权字符校验，支持单帖，缺串帖和长帖能力识别。
- **自主接入**　使用用户授权的 X API，先上传附件，再用 POST /2/tweets 发帖。串帖逐条关联上一条的 ID。核算用量计费，禁止用网页脚本自动发帖。
- **验收方法**　保存每条帖子 ID。中途失败只核实未完成部分，余额或权限不足时停止。
- **官方依据**　[Buffer 的 X（Twitter） 说明](https://support.buffer.com/articles/using-xtwitter-with-buffer-nA84XnWtuU) · [X 创建帖子](https://docs.x.com/x-api/posts/create-post) · [自动化规则](https://help.x.com/en/rules-and-policies/x-automation) · [按量计价](https://docs.x.com/x-api/getting-started/pricing)

#### TikTok · `tiktok`

单视频或多图。Buffer API 最多 35 张图片，视频和图片互斥。可选择自动或提醒。

- **项目现状**　已有视频、最多 9 图、AI 与商业声明。缺提醒、用户隐私选项和原生草稿交接。
- **自主接入**　优先验证 Content Posting API 的草稿上传，用户在 TikTok 收件箱完成。Direct Post 另需审核，未通过只限私密，纯自用或团队内部上传工具不符合其用途要求。
- **验收方法**　按 publish_id 查状态。把草稿送达、用户发布、仅自己可见和公开分开，保留用户选定的隐私与商业声明。
- **官方依据**　[Buffer 的 TikTok 说明](https://support.buffer.com/articles/using-tiktok-with-buffer-oGEroY9Of2) · [TikTok Content Posting API](https://developers.tiktok.com/docs/en/content-posting-api-overview) · [草稿上传](https://developers.tiktok.com/docs/en/content-posting-api-get-started-upload-content) · [直发审核要求](https://developers.tiktok.com/docs/en/content-sharing-guidelines) · [结果查询](https://developers.tiktok.com/docs/en/content-posting-api-track-post-status)

#### Substack Notes · `substack`

仅 Notes 短帖，可发文字、最多 6 图或单视频，不含长文和邮件通讯。

- **项目现状**　已有 Notes 文案和媒体字段，自动发帖依赖 Buffer。
- **自主接入**　本次未查到普通开发者可直接申请的官方 Notes 写入说明。当前使用[官网编辑器](../src/direct/browser.ts)填写正文、选择媒体和提交。没有新作品链接或无法核实正文时保留为待核实。
- **验收方法**　人工粘贴原帖链接需标注来源，不能将复制成功、打开编辑器或提醒送达记作已发。
- **官方依据**　[Buffer 的 Substack Notes 说明](https://support.buffer.com/articles/using-substack-with-buffer-lDbUYyIq4R) · [Substack API 条款](https://substack.com/api-tos) · [Notes 说明](https://support.substack.com/hc/en-us/articles/14564821756308-Getting-started-on-Substack-Notes)

## 共用开发任务

1. **先拆分平台与发布方式。** [平台定义](../src/platforms/definition.ts)中的 `overseas()` 目前固定使用 `buffer`。保留既有平台 ID，在账号绑定上记录发布方式、平台用户 ID 和主页、频道、画板或门店 ID。旧账号与历史任务仍使用原来的连接方式。OAuth 登录由用户在官方授权页完成，密钥和刷新令牌沿用[本机加密](../src/session.ts)。
2. **按账号提供选项。** 在[账号页](../web/Platforms.tsx)明确区分“授权直发”和“提醒我发布”。从账号、权限和稿件类型共同计算可用操作。不要给个人号显示仅商业号可用的功能。缺少授权时允许写稿、预览、导出。
3. **明确素材去向。** 优先按原生接口直接上传。Instagram 和 Threads 部分素材需要平台服务器能读取的地址，不能传入本机路径。若要经外部存储中转，先说明目的地与保留时间。没有合适来源时提示人工完成。
4. **分开处理排期与回执。** 在[发布队列](../src/queue.ts)和[日历](modules/calendar.md)保存最终账号、授权代次、执行位置和稿件快照。平台支持原生预约时记录远端编号，否则标明本机到时需在线。提交超时先查原稿，禁止静默改走另一条通道重发。
5. **验收用可核对的证据。** 分别记录模拟通过、真实授权、素材上传、草稿或提醒、平台接收、公开可见。每次测试都核对账号与原始作品 ID 或链接。覆盖撤权、限流、素材处理中、提交后断线、重启和重登换号。提醒或草稿完成不能计入自动发布成功率。

回到[当前 Buffer 连接方式](overseas.md) · [账号管理](modules/accounts.md) · [投递与核实](modules/delivery.md)
