# 海外内容分发

使用“海外直连”请看[自主登录、投稿和验收说明](overseas-login.md)与[12 个平台支持的内容](overseas-content.md)。下文说明原有 Buffer 连接流程。

[Buffer](https://buffer.com/) 是第三方社交媒体管理服务。Easy GEO 使用 [Buffer 官方 API](https://developers.buffer.com/guides/getting-started.html) 连接 12 个海外平台并查询发布结果。国内外平台按用途分在一起。可在“平台账号”里把“全部地区”改成“海外”，再按用途筛选。每个平台一次连接一个渠道，支持与国内平台合并提交。[查看账号页截图](overseas-platforms.png)

## 只写稿和预览

不用注册 Buffer 也可以准备内容。在“内容发布”里选视频、图文或动态，找到海外平台，点“选用写稿”。打开“AI 分平台写稿”可直接编辑、预览最终文案并复制。默认用英文生成，也可以在创作说明里指定语言。手工编辑不会自动翻译。保存草稿、预检和本机生成均不会请求 Buffer。

```powershell
npm run geo -- platforms all all global
npm run geo -- platforms all video global
npm run geo -- platforms video all global
npm run geo -- options video youtube
npm run geo -- check examples/overseas-post.json
```

未连接时预检会提示需要连接，同时返回 `previews` 各站字段和 `captions` 最终文案。除独立标题外，标题、正文和话题会合并后计算长度。表情、换行、链接和不同语言的计数因渠道而异，本机估算规则参考 [Buffer 字数和必填项说明](https://developers.buffer.com/guides/character-limits.html)。

## 选择渠道

**视频、图文和动态都可用** 的平台有 7 个。

- **Facebook** `facebook` 发布公共主页普通帖子。群组只能走提醒流程，本版不列为可连接目标。
- **X** `x` 对应 Buffer 的 `twitter`，按普通账号 280 加权字符预检，最多 4 张图片。
- **Threads** `threads` 发送单条帖子，最多 500 个 Unicode 码点。
- **LinkedIn** `linkedin` 支持个人和组织渠道，连接前核对所选身份，文案上限按 3000 计算。
- **Bluesky** `bluesky` 按 300 个字素簇估算，最多 4 张图片。
- **Mastodon** `mastodon` 本机按 500 预检，发送前再查具体实例的上限，最多 4 张图片。
- **Substack Notes** `substack` 发送短帖 Notes，最多 6 张图片。暂未接入邮件通讯或长文。

**其他 5 个平台** 按各自的创作入口处理。

- **YouTube** `youtube` 支持单视频。[Buffer 帮助中心](https://support.buffer.com/en-us/articles/using-youtube-shorts-with-buffer-Jl8iR6jIck)只确认 Shorts。[接口字段](https://developers.buffer.com/types/YoutubePostMetadataInput.html)与本机表单也列有普通视频，能否发出尚待实测。选择分类、可见范围、儿童受众和 AI 声明。标题与说明分开，均不可含尖括号。说明最多 5000 字。
- **TikTok** `tiktok` 支持视频和图文，需明确 AI 声明和商业推广类型。图文单列标题，最多 90 字。视频标题并入说明，含话题最多 2200 字。[TikTok 投稿字段](https://developers.buffer.com/types/TikTokPostMetadataInput.html)
- **Instagram** `instagram` 支持图文和单视频 Reels，视频同时分享到动态。需要 AI 声明，文案上限 2200。只提供能自动发布的渠道，个人账号的提醒式发布暂未接入。[Instagram 投稿字段](https://developers.buffer.com/types/InstagramPostMetadataInput.html)
- **Pinterest** `pinterest` 一张图片或一个视频，标题独立，需有说明文字。连接时选择账号与画板，提交前重新核对画板。[Pinterest 投稿字段](https://developers.buffer.com/types/PinterestPostMetadataInput.html)
- **Google Business Profile** `googlebusiness` 支持门店最新动态和单图更新。请勿在正文放电话号码。本版不创建活动或优惠。[商家动态字段](https://developers.buffer.com/types/GoogleBusinessPostMetadataInput.html)

工作台海外入口接受一个 MP4 或 MOV 视频，最大 1 GB，或最多 9 张 JPG、PNG 图片，每张最大 20 MB。平台要求更少图片时按其限制。上传使用 [Buffer 托管接口](https://developers.buffer.com/guides/hosting-media.html)，大文件按 48 MiB 分段。当地网速、视频时长、分辨率、账号权限和套餐都会影响结果。海外长文、自动切分长串及提醒式发布未在本轮接入。

## 连接与发布

1. 先在 Buffer 关联目标账号，到 [API 设置](https://publish.buffer.com/settings/api) 创建个人密钥，授予读取账号、读取帖子、创建帖子和上传素材的权限。详见[授权说明](https://developers.buffer.com/guides/authentication.html)。
2. 在 Easy GEO 的“平台账号”找到目标平台，点“连接 Buffer”。在本机密码框中输入密钥，点“读取渠道”，从组织、账号和画板列表明确选择。确认后由 Windows DPAPI 加密保存到本机。不要把密钥写入稿件、代码、聊天或命令行参数。
3. 选好账号、素材和稿件，确认声明。点发布会把对应文案及素材发给 Buffer，要求立即发送。不同目标分别上传素材。国内渠道走原有浏览器流程。选择哪些平台，就向哪些渠道提交。
4. 查看“发布记录”。若显示“Buffer 处理中”，点“查询回执”读取远端状态。只有 Buffer 返回 `sent` 才计为已接收。公开展示仍取决于平台审核和可见范围。断开 Easy GEO 连接只清理本机授权，已交给 Buffer 的任务需在 Buffer 中管理。

### 回执与重试

- `forwarded` 已取得 Buffer 稿件编号，可能处于排队、发送、待审批或草稿状态。查询回执不会创建新稿件。
- `accepted` 已收到发送成功状态。`rejected` 表示远端报告发送失败，请到 Buffer 处理，工作台不自动重发。
- `unknown` 表示已尝试提交但无法确认结果，先核实 Buffer 记录，避免重复发布。
- `failed` 和 `expired` 表示确认未提交或需要重新连接。重试前核对当前账号。

对应的远端状态见 [Buffer PostStatus](https://developers.buffer.com/types/PostStatus.html)，账号类型和投递方式见[发布与排期](https://developers.buffer.com/guides/posts-and-scheduling.html)。

## API 和命令行

本机 API 的令牌与 Buffer 密钥相互独立。以下接口沿用工作台的本机鉴权。

- `GET /api/platforms?region=global` 和 `GET /api/options?region=global&kind=video` 返回目录及字段。按 `region` 筛选地区，按 `group` 筛选用途。用 `provider=buffer` 识别需要通过 Buffer 连接的渠道。声明字段属于 `owner=user`，放在稿件顶层。
- `POST /api/platforms/:id/channels` 请求体包含 `token`，仅列出可供选择的渠道。连接时向 `POST /api/platforms/:id/login` 提交 `token`、`organizationId` 和 `channelId`，Pinterest 另加 `board`。
- `POST /api/check` 和 `POST /api/jobs` 与常规稿件共用入口。后者会真实提交，必须带 `Idempotency-Key`。不要用新请求编号重放超时的任务。
- `POST /api/jobs/:id/sync/:platform` 只查询指定目标的 Buffer 回执。工作台和 CLI 的普通状态查询读取本地记录。

如果已在本机为 CLI 配置环境变量 `EASY_GEO_BUFFER_TOKEN`，可执行 `channels 平台ID` 和 `connect 平台ID 组织ID 渠道ID [画板ID]`。使用界面连接成功后，无需为 CLI 配置密钥。对 `forwarded` 目标执行 `sync 任务ID 平台ID` 即可更新回执。

## 验证范围

[海外集成测试](../test/overseas.test.ts) 在隔离数据库和本机 Chrome 中运行，模拟 Buffer 的 GraphQL 与上传响应，覆盖 12 个渠道、30 种平台与内容组合、媒体分段、账号匹配、回执检查和异常处理。未使用真实 Buffer 密钥，尚未验证真实账号能否成功发出内容。
