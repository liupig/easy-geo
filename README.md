# Easy GEO · 多平台上传与发布

把已经做好的视频、图片、Markdown 文章或文字动态交给一个本机服务。你可以在网页拖入文件，也可以从其他编辑器通过 **MCP、Skill、命令行或 REST API** 调用。内容制作留在你习惯的工具里，Easy GEO 负责账号连接、文件上传、平台校验、提交和回执。无需配置模型或模型密钥。

支持 Windows、macOS 和 Linux。[桌面部署](docs/desktop.md) · [29 个平台的投稿参数](docs/publish-requirements.md) · [外部工具接入](#外部工具接入) · [MIT 许可证](LICENSE)

**验证范围**　请查看当前工作区的[支持与验收](http://127.0.0.1:17321/#support)和[投稿参数](http://127.0.0.1:17321/#requirements/douyin)。官网入口检查、模拟测试、真实回执和公开可见状态分别记录。平台登录、额外声明、风控或权限变化都可能阻止投稿。

[架构设计与模块索引](docs/architecture.md) · [发布回执](docs/modules/delivery.md) · [内容库与素材](docs/modules/library.md) · [多账号](docs/modules/accounts.md) · [定时与日历](docs/modules/calendar.md)

## 开始使用

安装 Node.js 22.15+ 和 Chrome 或 Edge。下载并解压[源码](https://github.com/liupig/easy-geo/archive/refs/heads/main.zip)后，Windows 双击 `start.cmd`，macOS 或 Linux 执行 `sh start.sh`，首次启动会安装依赖。也可以通过 Git 克隆后启动。

```powershell
git clone https://github.com/liupig/easy-geo.git
cd easy-geo
npm ci
npm start
```

在[支持与验收](http://127.0.0.1:17321/#support)查看各平台已接入的内容类型、投稿要求和本机验收记录。官网、海外直连和 Buffer 分开统计。点击状态卡片筛选，再展开平台查看最近的回执或试填说明。试填通过仅说明编辑器填写完成。平台接收、后台发布和访客可读分别标记，登录状态单独显示。

1. 在[本机工作台](http://127.0.0.1:17321)的“平台账号”连接目标平台，由本人完成登录和验证。
2. 在“内容发布”选择视频、图文、文章或动态。拖入成品文件或导入 Markdown，填写标题、正文和必要的投稿字段。已有文件可直接复用。
3. 勾选目标账号。需要分别填标题、标签、分区等字段时，打开“分平台设置”。用“核对各平台定稿”检查必填项、声明、重复记录及各平台最终内容。
4. 确认后点击发布按钮。公众号只存平台草稿。海外投稿可以选择[直连](docs/overseas-login.md)或 [Buffer](docs/overseas.md)。Buffer 会接收所选稿件和文件。
5. 在“发布记录”按平台查询回执、链接和公开状态。回执不明时先核实原作品。历史草稿和定时任务从这里打开。支持保存当前草稿、另存版本及多账号排期。

**上传文件只会把文件复制到本机服务。** 只有单独提交才会启动外部投稿。关闭本机服务不会撤回已经提交的请求或远程预约。

### 导入带本地图片的 Markdown

在“内容发布”切换到“文章”或“图文”，点击“导入 Markdown → 选择稿件文件夹”。例如稿件用 `![示意图](./图片/流程图.png)`，就选包含这篇稿件和“图片”子目录的文件夹。有多篇稿件时再选其中一篇。已经粘贴过正文时，可以只补充图片。浏览器无法仅凭一段文字访问电脑里的文件。

- **文章**会保留插图位置和重复引用。CSDN、掘金等 Markdown 编辑器取得上传地址后回填原位，知乎等富文本编辑器按段落插图。公众号仅保存到平台草稿箱。标题、表格、代码块的样式取决于平台编辑器。
- **图文**按首次出现顺序提取配图，重复的图片合并，最多 9 张。小红书、微博、B 站动态使用相册，正文与图片分开。
- 文件夹中只有正文引用的图片会复制到本机素材库，原文件保持不变。支持 JPG、PNG 和静态 WebP、GIF、AVIF，单张不超过 20 MB。缺图或文件重名时按提示补充或改选完整目录。文章中的外链图片需在“已上传文件”转存。导入和保存本机草稿不会向平台投稿。
- 命令行可执行 `node skills/easy-geo/scripts/geo.mjs import-md 稿件.md 新稿.json article`。图文改用 `photo`。图片在相邻目录时，可追加包含稿件和图片的共同目录。再按目标平台填写字段、校验和预览。

**B 站动态**　图文和纯文字动态可能出现[哔哩哔哩动态使用规范](https://t.bilibili.com/h5/dynamic/specification)。本人同意后可勾选本次确认选项，外部工具在用户明确同意后传入顶层 `biliDynamicRules: true`。程序仅在识别到该规范弹窗时确认发送。动态创建成功后，使用作品链接核对正文和配图。

**抖音扫码验证**　发布时请保留抖音创作窗口。如果工作台显示“待扫码验证”，请在 5 分钟内用抖音 App 扫描该窗口的二维码，并在手机上确认。扫码提示消失后，程序继续等待投稿回执，无需再次点击发布。如果窗口关闭、验证超时或缺少回执，请在“发布记录”中选择“核对作品管理”，用原投稿账号核实。系统不会自动补发。

升级后如果工作台提示平台数量不足，请先等现有任务完成，关闭旧版服务进程，再双击 `start.cmd`。仅刷新网页不会更新正在运行的后端。原来的本机账号、草稿和发布记录会保留。

### 平台目录

[平台账号](docs/platform-directory.png)和发布页都按用途展示平台。默认显示全部地区，共 **29 个平台**。地区、搜索和“仅已连接”可以组合使用，分区数字随筛选结果更新。选择“国内”时，四个分区分别有 4、4、6、3 个平台。

- **视频创作** `video`（6）包括抖音 `douyin`、哔哩哔哩 `bilibili`、快手 `kuaishou`、微信视频号 `channels`、YouTube `youtube`、TikTok `tiktok`。
- **社交与社区** `community`（12）包括小红书 `xiaohongshu`、微博 `weibo`、知乎 `zhihu`、简书 `jianshu`、Instagram `instagram`、Facebook `facebook`、X `x`、Threads `threads`、LinkedIn `linkedin`、Bluesky `bluesky`、Pinterest `pinterest` 和 Mastodon `mastodon`。
- **媒体资讯** `media`（8）包括今日头条 `toutiao`、微信公众号 `wechat`、百家号 `baijiahao`、搜狐号 `sohu`、网易号 `netease`、企鹅号 `penguin`、Google Business Profile `googlebusiness` 和 Substack Notes `substack`。
- **技术写作** `tech`（3）包括 CSDN `csdn`、稀土掘金 `juejin`、博客园 `cnblogs`。

分区按主要用途划分。选择发布内容类型时，工作台会列出各分区中所有支持该类型的平台。例如，选择“视频”还可以看到社交与社区中的 Instagram。不同分区的平台可以一起选。

“内容发布 → 海外直连”提供[12 个平台的 43 种投稿选项](docs/overseas-content.md)。YouTube 网页频道可直接在主发布页的「视频」「图文」「动态」中勾选，支持普通视频、Shorts、社区图片帖和文字帖。网页直连不向 Buffer 发送稿件，最后在官网确认。服务端已开通的官方授权可通过接口投稿。官网辅助填稿需要在平台完成确认。详见[授权、素材与验收说明](docs/overseas-login.md)。

[Buffer](https://buffer.com/) 是第三方社交媒体管理服务。原有一键发布和远端预约选择 Buffer 渠道时，文案和素材会发送到 Buffer。预览和复制文案无需连接。[各站限制与连接方法](docs/overseas.md) · [按海外地区筛选的账号页](docs/overseas-platforms.png)

### 国内平台支持的内容类型

- **视频** `video` 可选抖音、小红书、B 站、快手、微信视频号、百家号。每次一个 MP4 或 MOV，本机上限 2 GB。视频号短标题要求 6–16 字。百家号视频只填写标题，另传一张横版 JPG 或 PNG 封面，图片 ID 放在顶层 `cover`，不放进 `media`。其他目标不会收到这张封面。B 站要求标签与创作声明，可指定分区，封面空白时默认选择首张推荐帧。
- **图文** `photo` 可选小红书、微博、B 站动态。每次 1–9 张 JPG 或 PNG，每张上限 20 MB。
- **文章** `article` 可选媒体资讯组全部 6 个平台、技术写作组全部 3 个平台，以及知乎和简书。公众号只写入草稿箱，需到平台补齐封面、排版并确认发表。其余 10 个目标尝试直接投稿。CSDN 要求标签，文章类型默认“原创”，创作声明默认“无声明”。掘金要求分类和有效标签。
- **动态** `post` 可选微博和 B 站，支持纯文本。带图时选择图文。

本机校验覆盖字段、文件类型和大小。封面的长宽比、站点权限、来源、分类及额外声明由各站最终校验。遇到不可操作的必填项或验证会停止，提交后无法确认结果时请先核实平台记录。行业调研和后续候选平台见[内容分发调研](docs/content-distribution-platforms.md)。

## 分平台设置

网页、脚本和 API 共用同一套平台参数。稿件和素材由调用方提供。旧版本的本机写稿接口、改稿接口及 `generate`、`suggest` 命令已移除。旧草稿中的 `brief` 仍可读取，不会随投稿发送。

**字段**　用 `options` 读取当前版本支持的选项。每个站点和类型有独立的字段、必填项、枚举、长度和写作风格。以下规则同时用于网页、API 预览和发布队列。

- `variants[平台ID]` 中的字段覆盖共用值，未写入的字段继承共用稿。各站只收到自己适用的最终字段。创作说明 `brief` 不会被填进发布页。重试使用任务创建时的版本。
- `owner=ai` 为兼容已有客户端保留，表示可按平台设置的文案字段。B 站视频支持标题、简介、最多 10 个标签和 30 个分区。CSDN 和掘金支持摘要，掘金还可以指定分类。单独修改共用稿中的分类或分区会覆盖平台独立值。
- `owner=setting` 是额外设置。B 站 `biliCover` 可指定第 1 至 5 张系统推荐帧，实际可用数量取决于上传结果。未指定时仅在封面为空时选首张。
- `owner=user` 字段放在请求顶层。单篇选择优先于 `options` 返回的 `defaultValue`，没有默认值的必填项仍由用户提供。`unmanaged` 列出未接入自动操作的站点选项，例如 B 站定时发布、合集和商业推广。选项随适配器发布，平台改版后需要重新核验。

## 外部工具接入

工作台左下角的“外部工具接入”提供本机路径和可复制的 MCP 配置。所有客户端共用当前用户的本机服务，程序只监听回环地址。不要把令牌写进聊天或提交到仓库。

### MCP

在网页中填写允许访问的成品文件夹绝对路径，复制配置到支持 stdio 的客户端。也可在项目目录运行下面的命令输出 JSON。配置中的可执行文件和脚本均为绝对路径，编辑器无需在项目目录启动。

```powershell
node skills/easy-geo/scripts/geo.mjs config "D:\Exports"
```

- `geo_platforms` 查询平台和默认账号状态，`geo_options` 查询字段。文件工具只接受配置目录内的文件，符号链接解析后也须在目录内。请只授权存放成品的文件夹。
- `geo_upload` 接收 path，返回素材 id。按顺序把 id 填入 media。含本地图的 Markdown 用 `geo_import_markdown` 返回草稿，补齐 platforms 等字段。
- `geo_check` 接收 draft，返回各平台预览、错误和重复记录。通过后，在同一 MCP 进程内保留最近 20 份预检定稿，每份有效 30 分钟。
- 仅在用户明确授权发布时，用 `geo_submit` 传入预检返回的 requestId 和 `confirmed: true`。只能提交该次预检的定稿，账号变化会拒绝。重复调用同一个 requestId 返回原任务。
- `geo_status` 传入 jobId 查看回执。进程重启、断线或预检过期后，用 `geo_recent` 查看最近任务，再决定是否重新预检。收到任务编号不代表已经发布成功。

### Skill 与命令行

把整个 [easy-geo](skills/easy-geo/SKILL.md) 目录复制到编辑器支持的技能目录。脚本只依赖 Node.js。安装后可直接提出请求。

> 用 $easy-geo 把成品目录里的 MP4 上传到本机，预检抖音和小红书，保留我的标题，不要发布。

下面的命令只查询或预检。

```powershell
npm run geo -- platforms
npm run geo -- platforms article media
npm run geo -- platforms all tech
npm run geo -- platforms all all global
npm run geo -- platforms all video global
npm run geo -- check examples/overseas-post.json
npm run geo -- check examples/media-article.json
npm run geo -- options video bilibili
npm run geo -- check examples/post.json
npm run geo -- recent
```

运行 `npm run geo -- upload "D:\Exports\video.mp4"` 导入成品，把返回的 id 放入请求 JSON 的 media 数组。用 `check 文件.json` 预检，或用 `save 文件.json` 保存到工作台。明确要提交时用 `key` 创建请求编号，再执行 `submit 文件.json 请求编号 预检快照`，最后用 `wait 任务ID` 查看回执。预检快照取自 check 返回的 snapshot。网络超时重试必须沿用原请求编号和请求体。

## REST API

服务只监听 `127.0.0.1:17321`。本机脚本用 `Authorization: Bearer <本机令牌>`，不要把令牌提交到 Git 或交给第三方。PowerShell 示例只做预检。

```powershell
$base = 'http://127.0.0.1:17321/api'
$token = (Get-Content -Raw -LiteralPath "$HOME\.easy-geo\api-token").Trim()
$headers = @{ Authorization = "Bearer $token" }
Invoke-RestMethod -Uri "$base/platforms" -Headers $headers
$body = [IO.File]::ReadAllBytes((Resolve-Path 'examples/post.json').Path)
Invoke-RestMethod -Uri "$base/check" -Method Post -Headers $headers -ContentType 'application/json' -Body $body
```

- `GET /api/options?kind=video&platform=bilibili` 列出该站该类型的字段和可选值。可按 kind、group、platform 组合筛选。每项含 mode 和可填字段，cover 为 required 时需另传图片封面。
- `GET /api/platforms` 返回用途分类 groups、地区 regions、平台能力 platforms 和最近的账号状态 accounts。用 `GET /api/platforms?kind=article&group=media` 筛选媒体资讯组的文章目标。`kind` 是内容类型，`group` 是用途分类，`region` 是地区（`cn` 国内、`global` 海外）。三个筛选项都可以省略或组合使用。例如 `GET /api/platforms?group=video&region=global` 返回 YouTube 和 TikTok。旧版 `group=global` 仍等同于 `region=global`。登录用 `POST /api/platforms/:id/login`，轮询 platforms 直至 connected。用 `POST /api/platforms/:id/verify` 检测创作页。用 `DELETE /api/platforms/:id` 移除本机保存的登录状态。
- `POST /api/media` 采用 multipart/form-data 的单个 file 字段。返回 id、kind、name、size。服务端只接受已上传的素材 ID。
- `PUT /api/drafts` 按类型保存一份草稿，`GET /api/drafts` 还原草稿和素材信息。
- `POST /api/check` 仅做本地校验，返回 ok、errors、各平台最终值 previews、操作 modes 和海外平台最终文案 captions。publish 表示投稿，draft 表示写入平台草稿箱。与发布使用相同的请求体。预检成功后返回 snapshot。提交时可通过请求头 `X-Checked-Draft` 带回该值，以防稿件或登录账号在预检后发生变化。
- `POST /api/jobs` **执行外部操作**，按预检中的 modes 分别投稿或保存平台草稿。请求头必须有 `Idempotency-Key`，建议用 UUID。所有客户端默认检查同账号相同内容。更换请求编号不能绕过查重。若已核实确需重复发布近期已接收、已存稿或计划中的内容，另发 `X-Confirm-Repeat: yes`。执行中及待核实的目标仍会被拦截。新任务返回 202 和任务对象，同一个键和内容返回已有任务，同一个键和不同内容返回 409。例子见 [动态请求](examples/post.json)。
- `GET /api/jobs/:id` 查询任务，`GET /api/jobs?limit=20&offset=0` 分页。调用 `POST /api/jobs/:id/cancel` 只取消排队项。调用 `POST /api/jobs/:id/retry/:platform` 仅允许重试 failed 或 expired 的目标。原始账号和登录代次必须仍有效，重新登录后需核实并另建目标。
- 正文 JSON 包含 kind、platforms、title、body、tags、media、original、category，可选 brief、variants 和 cover。除了动态都要标题，除了视频都要正文。tags 为最多 5 个字符串，B 站视频最多 10 个，不带井号。CSDN 文章默认 `original: true`、`csdnDeclaration: "无声明"`，显式设置 `original: false` 将阻止提交。B 站视频的 biliDeclaration 默认“内容无需标注”，也可选“含AI生成内容”“含虚构演绎内容”“内容含营销信息”“个人观点，仅供参考”。暂不支持需要另填来源的转载稿。biliCategory 可填“音乐”等 B 站分区，留空使用平台推荐。掘金 category 可选后端、前端、Android、iOS、人工智能、开发工具、代码人生、阅读。示例中未涉及的可选字段可以省略。

每个任务的 deliveries 独立流转。queued 为排队，preparing 为填写，submitting 为可能已发起提交，verifying 为等待本人扫码，accepted 表示收到投稿成功提示、成功页、带作品编号的投稿成功回执或 Buffer 的 sent 回执，forwarded 表示等待 Buffer 最终结果，可通过 `POST /api/jobs/:id/sync/:platform` 查询，rejected 表示 Buffer 报告发送失败，drafted 表示已收到平台草稿保存回执，failed 表示提交前失败，expired 表示需重新登录，unknown 表示提交结果不明，canceled 表示排队期间取消。队列最多同时发布到 3 个不同平台，同一平台串行。服务重启后继续排队项，填写中断标为未提交，提交或扫码验证中断标为待核实。

## 本地数据与开发

- `~/.easy-geo/easy-geo.sqlite` 保存账号状态、加密会话、草稿、素材索引、任务和结果。Windows 使用 DPAPI，macOS 和 Linux 使用独立权限受限的本地密钥。详见[数据与迁移](docs/desktop.md)。
- `%USERPROFILE%\.easy-geo\media` 存放原始上传副本，清空编辑器保留素材文件，便于历史任务重试。文案和素材未加密。注意大文件磁盘占用。
- `%USERPROFILE%\.easy-geo\api-token` 首次运行生成。按单用户受信任电脑设计。请勿将服务通过反向代理或端口转发对外开放。
- `npm run build` 检查 TypeScript 并构建前端，`npm test` 使用临时数据库、离线模拟站点和本机浏览器，不会向真实平台发布。另可执行 `npm run probe` 或 `npm run probe -- channels wechat baijiahao` 检测各站公开登录入口，它需要联网，使用全新隔离会话。

### 如何新增平台

1. 在 [src/platforms](src/platforms/) 下创建与稳定 ID 同名的 TypeScript 文件，实现 [PlatformModule](src/platforms/definition.ts)。参考 [搜狐号](src/platforms/sohu.ts) 或支持两种内容的[百家号](src/platforms/baijiahao.ts)。同一文件维护名称、分类、图标、内容类型、字段、写作风格、登录入口、编辑操作和回执规则。图标放在 [web/icons](web/icons/)。
2. 在[统一入口](src/platforms/index.ts) 导入模块并加入 adapters。平台 ID 会写入本地账号、任务和草稿，发布后保持稳定。目录、API、前端、投稿选项与队列都读取这份注册表。前端构建只提取可展示的元数据。复用现有字段时无需改其他平台清单。
3. 海外模块使用 `overseas` 定义格式和元数据，参考 [YouTube](src/platforms/youtube.ts)。渠道授权、上传、发帖及回执由 [Buffer 客户端](src/buffer.ts) 处理。国内浏览器模块的 prepare 返回最后要点击的控件。可能提前触发提交的操作必须先调用 beforePublish。仅存草稿的类型设置 mode 为 draft 并配置 draftSuccess，参照[微信公众号](src/platforms/wechat.ts)。提交前检查已有成功提示，提交后仅接受对应操作的明确回执。
4. 在[分发测试](test/distribution.test.ts) 增加拦截全部请求的离线页面，检查实际写入值、素材、回执与失败路径。运行构建、自动化测试和公开入口检测。真实投稿需要另行获得账号与内容授权。

## 开源许可

Easy GEO 的项目代码、文档和 Skill 采用 [MIT 许可证](LICENSE)。分发副本时请保留版权声明和许可文本。第三方依赖、商标及图标分别遵循各自的许可和使用条款。

国内平台图标取自对应站点公开的 favicon 或应用图标，海外图标来自 [Simple Icons 13.21.0](https://github.com/simple-icons/simple-icons/tree/13.21.0)，仅用于在工作台中识别平台。Easy GEO 与所列平台没有隶属关系。
