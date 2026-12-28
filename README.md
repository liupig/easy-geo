# Easy GEO · 多平台发布

面向 Windows、macOS 和 Linux 的本机多平台内容发布工作台。[部署、后台模式与账号隔离](docs/desktop.md) · [29 个平台投稿参数与规划](docs/publish-requirements.md)。网页、AI Skill 和 REST API 共用本机服务。选好多个目标后只提交一次，后台按平台分别上传、填写、提交并等待回执。公众号仅保存平台草稿。默认账号用于一键发布。同平台可以再添加多个账号，按组选择、分别指定定稿和执行时间。海外投稿可使用[海外直连](docs/overseas-login.md)，也可在原有一键发布流程通过 [Buffer API](docs/overseas.md) 发送。

**验证范围**　请查看当前工作区的[支持与验收](http://127.0.0.1:17321/#support)和[投稿参数](http://127.0.0.1:17321/#requirements/douyin)。官网入口检查、模拟测试、真实回执和公开可见状态分别记录。平台登录、额外声明、风控或权限变化都可能阻止投稿。

[架构设计与模块索引](docs/architecture.md) · [发布回执](docs/modules/delivery.md) · [内容库与素材](docs/modules/library.md) · [多账号](docs/modules/accounts.md) · [定时与日历](docs/modules/calendar.md)

产品资料　[GitHub 同类产品调研](docs/github-publishing-tools.md) · [产品规划](docs/product-roadmap.md) · [v0.2–v0.4 实施指南](docs/implementation-guide.md) · [内容分发平台调研](docs/content-distribution-platforms.md)

## 开始使用

安装 Node.js 22.15+ 和 Chrome 或 Edge。Windows 双击 `start.cmd`，macOS 或 Linux 执行 `sh start.sh`，首次启动会安装依赖。也可以在项目目录运行以下命令。

```powershell
npm ci
npm start
```

在[支持与验收](http://127.0.0.1:17321/#support)查看各平台已接入的内容类型、投稿要求和本机验收记录。官网、海外直连和 Buffer 分开统计。点击状态卡片筛选，再展开平台查看最近的回执或试填说明。试填通过仅说明编辑器填写完成。平台接收、后台发布和访客可读分别标记，登录状态单独显示。

1. 访问 [本机工作台](http://127.0.0.1:17321)，进入“平台账号”，点击“去登录”，在平台官网完成登录和必要确认。工作台自动获取授权或验证官网会话，在本机加密保存。海外平台登录后可点[直连投稿](docs/overseas-login.md)，也可单独[连接 Buffer](docs/overseas.md)。普通用户无需填写开发者凭据。
2. 在“内容发布”选择类型并编辑。步骤条可跳转到平台选择和发布前核对。编辑停顿后自动保存恢复记录，手动草稿与内容库版本独立保留。文章和图文可以用“导入 Markdown”一次选入稿件和配图。各平台的格式、分类和标签规则不同，请核对预览。
3. 选择已登录的目标。点击“AI 分平台写稿”可生成并编辑各平台的独立版本，应用后可以保存草稿。核对文案、标签和各站声明，再核对按钮下方的操作说明。“一键发布”会尝试真实投稿。只选公众号时显示“保存到平台草稿箱”，与其他平台混选时显示“提交到 N 个平台”，公众号仍只保存草稿。账号登录、原创确认和可能出现的安全验证由本人完成。平台审核通过时间无法由本机服务控制。
4. “发布记录 → 投稿核验”按平台统计回执、链接和公开情况，可一次查询最多 5 条记录。打开“回执详情”查阅定稿和时间线，查询原作品，或在平台后台核对后补录。重试只适用于已确认未提交、原连接仍有效的目标。
5. “存入内容库”会建立稿件或保存新版本。可关联选题、填写来源和锁定事实。在“内容库”选择稿件，查看版本、生成候选稿、恢复历史版本或回到工作台。在“版本差异对比”查看字段和正文增删。AI 改稿会提示新增数字和链接，应用前请核对。“素材与排版”支持文件夹、收藏、拖动裁剪、视频截帧、正文插图、排版模板和按平台预览。截帧需要本机 PATH 中有 FFmpeg。
6. 在“平台账号 → 账号健康”查看身份、连接时间和异常。通过“多账号与分组”添加附加账号。“内容发布 → 多账号与排期”按账号选择当前稿件或其他已保存稿件，核对后提交。在“发布日历”按列表、周或月查看，本机计划支持每日、工作日和每周循环，预警时间冲突，可批量改期或取消。关闭本机服务不会取消已提交的 Buffer 预约。

### 导入带本地图片的 Markdown

在“内容发布”切换到“文章”或“图文”，点击“导入 Markdown → 选择稿件文件夹”。例如稿件用 `![示意图](./图片/流程图.png)`，就选包含这篇稿件和“图片”子目录的文件夹。有多篇稿件时再选其中一篇。已经粘贴过正文时，可以只补充图片。浏览器无法仅凭一段文字访问电脑里的文件。

- **文章**会保留插图位置和重复引用。CSDN、掘金等 Markdown 编辑器取得上传地址后回填原位，知乎等富文本编辑器按段落插图。公众号仅保存到平台草稿箱。标题、表格、代码块的样式取决于平台编辑器。
- **图文**按首次出现顺序提取配图，重复的图片合并，最多 9 张。小红书、微博、B 站动态使用相册，正文与图片分开。
- 文件夹中只有正文引用的图片会复制到本机素材库，原文件保持不变。支持 JPG、PNG 和静态 WebP、GIF、AVIF，单张不超过 20 MB。缺图或文件重名时按提示补充或改选完整目录。文章中的外链图片需在“素材与排版”转存。导入和保存本机草稿不会向平台投稿。
- 命令行可执行 `node skills/easy-geo/scripts/geo.mjs import-md 稿件.md 新稿.json article`。图文改用 `photo`。图片在相邻目录时，可追加包含稿件和图片的共同目录。再按目标平台填写字段、校验和预览。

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

[Buffer](https://buffer.com/) 是第三方社交媒体管理服务。原有一键发布和远端预约选择 Buffer 渠道时，文案和素材会发送到 Buffer。写稿、预览和复制文案无需连接。[各站限制与连接方法](docs/overseas.md) · [按海外地区筛选的账号页](docs/overseas-platforms.png)

### 国内平台支持的内容类型

- **视频** `video` 可选抖音、小红书、B 站、快手、微信视频号、百家号。每次一个 MP4 或 MOV，本机上限 2 GB。视频号短标题要求 6–16 字。百家号视频只填写标题，另传一张横版 JPG 或 PNG 封面，图片 ID 放在顶层 `cover`，不放进 `media`。其他目标不会收到这张封面。B 站要求标签与创作声明，可指定分区，封面空白时默认选择首张推荐帧。
- **图文** `photo` 可选小红书、微博、B 站动态。每次 1–9 张 JPG 或 PNG，每张上限 20 MB。
- **文章** `article` 可选媒体资讯组全部 6 个平台、技术写作组全部 3 个平台，以及知乎和简书。公众号只写入草稿箱，需到平台补齐封面、排版并确认发表。其余 10 个目标尝试直接投稿。CSDN 要求标签，文章类型默认“原创”，创作声明默认“无声明”。掘金要求分类和有效标签。
- **动态** `post` 可选微博和 B 站，支持纯文本。带图时选择图文。

本机校验覆盖字段、文件类型和大小。封面的长宽比、站点权限、来源、分类及额外声明由各站最终校验。遇到不可操作的必填项或验证会停止，提交后无法确认结果时请先核实平台记录。行业调研和后续候选平台见[内容分发调研](docs/content-distribution-platforms.md)。

## 分平台写稿

**网页**　选好平台后打开“AI 分平台写稿”，给出作品名、事实、亮点与写作要求，点击“生成全部文案”。切换平台查看、编辑或单独重写，点“应用到工作台”返回。生成和应用都不会自动投稿。“保存草稿”按类型保留一份，保存在 SQLite 中。删除所选平台会一并清除该站独立文案。生成内容可能补出不存在的细节，请核对事实再提交。

**模型**　网页生成使用本机 [Ollama](https://docs.ollama.com/api/chat) 的结构化输出。请先安装 Ollama 并准备本地模型，默认使用 `qwen3.5:4b`，也可在启动 Easy GEO 前设置 `$env:EASY_GEO_MODEL` 为已安装的完整模型名。服务仅向 `127.0.0.1:11434` 请求生成，首次调用会尝试启动本机 Ollama，不会自动下载模型。设置 `$env:EASY_GEO_AUTOSTART='0'` 可关闭自动启动。生成读取共用标题、正文、标签和创作说明，合计最多 3500 字。不读取账号会话、视频、图片或文件路径。外部 AI 和手工编辑可直接填写字段，不依赖 Ollama。

**字段**　用 `options` 读取当前版本支持的选项。每个站点和类型有独立的字段、必填项、枚举、长度和写作风格。以下规则同时用于网页、API 预览和发布队列。

- `variants[平台ID]` 中的字段覆盖共用值，未写入的字段继承共用稿。各站只收到自己适用的最终字段。创作说明 `brief` 不会被填进发布页。重试使用任务创建时的版本。
- `owner=ai` 可由 AI 生成。B 站视频支持标题、简介、最多 10 个标签和 30 个分区。CSDN 和掘金支持摘要，掘金还可以指定分类。单独修改共用稿中的分类或分区会覆盖 AI 推荐。
- `owner=setting` 是额外设置。B 站 `biliCover` 可指定第 1 至 5 张系统推荐帧，实际可用数量取决于上传结果。未指定时仅在封面为空时选首张。
- `owner=user` 字段放在请求顶层。单篇选择优先于 `options` 返回的 `defaultValue`，没有默认值的必填项仍由用户提供。写稿模型不能修改声明。`unmanaged` 列出未接入自动操作的站点选项，例如 B 站定时发布、合集和商业推广。选项随适配器发布，平台改版后需要重新核验。

## AI Skill 与命令行

[技能说明](skills/easy-geo/SKILL.md) 与命令行脚本放在同一目录。将整个 `skills/easy-geo` 复制到本机技能目录，例如 `$HOME/.codex/skills/easy-geo`，启动服务后即可使用。示例请求如下。

> 用 $easy-geo 列出 B 站视频投稿选项，再根据我给的简介，分别写抖音、小红书、B 站和快手的文案。先预览，不发布。

> 用 $easy-geo 把我选定的 MP4 发到抖音和小红书，标题用“春日骑行”，正文用“沿江十公里”，分别汇报提交结果。

不使用 AI 也可以在项目目录直接调用命令行。下面的示例只检查状态和参数。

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

AI 可以直接按选项编写稿件。要调用本机模型，可运行 `npm run geo -- generate examples/brief.json .local/preview.json`，请先创建 .local 目录，输出文件必须是新文件。然后用 `npm run geo -- check .local/preview.json` 逐站检查。命令 `save 文件.json` 会替换工作台中该类型的草稿，刷新网页后可继续编辑。

运行 `npm run geo -- upload "D:\video.mp4"` 将素材复制到本机服务，返回的 id 填入 JSON 的 media 数组。运行 `npm run geo -- key` 生成请求编号。需要实际发送时执行 `npm run geo -- submit 文件.json 请求编号`，随后用 `npm run geo -- wait 任务ID` 或 `status 任务ID` 查看进度。网络超时后，保持请求编号与正文不变再次调用 submit 会返回原任务。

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
- `POST /api/ai/generate` 接收与草稿相同的请求体，返回 model、draft 和 errors。可附加 `?platform=bilibili` 仅重写已选目标中的一个，其余版本保留。可在登录、上传或选择声明前写稿。响应中的 errors 是发布前待补项。模型输出结构异常会重试一次，失败不会覆盖原稿。
- `GET /api/platforms` 返回用途分类 groups、地区 regions、平台能力 platforms 和最近的账号状态 accounts。用 `GET /api/platforms?kind=article&group=media` 筛选媒体资讯组的文章目标。`kind` 是内容类型，`group` 是用途分类，`region` 是地区（`cn` 国内、`global` 海外）。三个筛选项都可以省略或组合使用。例如 `GET /api/platforms?group=video&region=global` 返回 YouTube 和 TikTok。旧版 `group=global` 仍等同于 `region=global`。登录用 `POST /api/platforms/:id/login`，轮询 platforms 直至 connected。用 `POST /api/platforms/:id/verify` 检测创作页。用 `DELETE /api/platforms/:id` 移除本机保存的登录状态。
- `POST /api/media` 采用 multipart/form-data 的单个 file 字段。返回 id、kind、name、size。服务端只接受已上传的素材 ID。
- `PUT /api/drafts` 按类型保存一份草稿，`GET /api/drafts` 还原草稿和素材信息。
- `POST /api/check` 仅做本地校验，返回 ok、errors、各平台最终值 previews、操作 modes 和海外平台最终文案 captions。publish 表示投稿，draft 表示写入平台草稿箱。与发布使用相同的请求体。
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
2. 在[统一入口](src/platforms/index.ts) 导入模块并加入 adapters。平台 ID 会写入本地账号、任务和草稿，发布后保持稳定。目录、API、前端、写稿选项与队列都读取这份注册表。前端构建只提取可展示的元数据。复用现有字段时无需改其他平台清单。
3. 海外模块使用 `overseas` 定义格式和元数据，参考 [YouTube](src/platforms/youtube.ts)。渠道授权、上传、发帖及回执由 [Buffer 客户端](src/buffer.ts) 处理。国内浏览器模块的 prepare 返回最后要点击的控件。可能提前触发提交的操作必须先调用 beforePublish。仅存草稿的类型设置 mode 为 draft 并配置 draftSuccess，参照[微信公众号](src/platforms/wechat.ts)。提交前检查已有成功提示，提交后仅接受对应操作的明确回执。
4. 在[分发测试](test/distribution.test.ts) 增加拦截全部请求的离线页面，检查实际写入值、素材、回执与失败路径。运行构建、自动化测试和公开入口检测。真实投稿需要另行获得账号与内容授权。

国内平台图标取自对应站点公开的 favicon 或应用图标，海外图标来自 [Simple Icons 13.21.0](https://github.com/simple-icons/simple-icons/tree/13.21.0)，仅用于在工作台中识别平台。Easy GEO 与所列平台没有隶属关系。
