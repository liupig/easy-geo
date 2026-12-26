# Easy GEO

Windows 本机多平台内容发布工作台。网页、AI Skill 和 REST API 共用一个 SQLite 任务队列。选好多个目标后只提交一次，后台分别上传、填写、点击发布、等待回执。每个平台可连接一个账号。

**验证范围**　当前版本验证了 10 个站点的未登录入口、模拟编辑页、账号隔离和本地队列。已用真实账号在抖音、小红书、B 站、快手的创作网页完成 720P 视频上传测试，未点击最终发布，尚未验收实际投稿和审核结果。适配器依赖创作页，页面调整、创作权限、额外审核、验证码、账号限制或必填信息都可能阻止发布。请按平台规则使用。系统不会跳过验证，也不会把草稿保存或单纯点击按钮计为平台接收。

## 开始使用

安装 Node.js 22.15+ 和 Chrome 或 Edge。双击 `start.cmd`，首次启动会安装依赖。也可以在项目目录运行以下命令。

```powershell
npm ci
npm start
```

1. 访问 [本机工作台](http://127.0.0.1:17321)，进入“平台账号”。按平台点击“去登录”，在独立浏览器里使用平台提供的二维码、手机号等方式登录。系统会通过后台浏览器验证会话并关闭窗口。可点“检测登录”复查创作页访问权限。
2. 在“内容发布”选择类型并编辑。可按类型保存一份本地草稿。各平台的格式、分类和标签规则不同，建议跨站文章使用纯文本。CSDN 和掘金使用 Markdown 编辑器。知乎和头条按文本输入，博客园跟随账号编辑器。部分平台只接收标题与正文。
3. 选择已登录的目标。点击“AI 分平台写稿”可生成并编辑各平台的独立版本，应用后可以保存草稿。核对文案、标签和各站声明，再点击“一键发布”。这会直接尝试真实投稿。账号登录、原创确认和可能出现的安全验证由本人完成。平台审核通过时间无法由本机服务控制。
4. “发布记录”逐站显示结果。可单独重试确认未提交的目标。提交之后缺少回执会标为“待核实”，请先核实作品记录。再次创建全新的任务可能导致重复发布。

### 已接入的适配器

- 视频 `video` 支持抖音 `douyin`、小红书 `xiaohongshu`、哔哩哔哩 `bilibili`、快手 `kuaishou`。每次一个 MP4 或 MOV，本机上限 2 GB。B 站视频要求标签与创作声明，会自动选择首张推荐视频帧作为空白封面。可在工作台指定分区。
- 图文 `photo` 支持小红书、微博 `weibo` 和 B 站动态。每次 1–9 张 JPG 或 PNG，本机每张上限 20 MB。
- 文章 `article` 支持 CSDN `csdn`、稀土掘金 `juejin`、知乎 `zhihu`、今日头条 `toutiao`、博客园 `cnblogs`。CSDN 要求原创确认与标签。掘金要求分类和有效标签。
- 动态 `post` 支持微博和 B 站，纯文本。带图时选择图文。

以上为工作台接受的输入范围，平台还会校验具体文件和内容。视频使用站点默认封面或可用的推荐封面。暂未接入微信公众号、微信视频号等其他站点。

## 分平台写稿

**网页**　选好平台后打开“AI 分平台写稿”，给出作品名、事实、亮点与写作要求，点击“生成全部文案”。切换平台查看、编辑或单独重写，点“应用到工作台”返回。生成和应用都不会自动投稿。“保存草稿”按类型保留一份，保存在 SQLite 中。删除所选平台会一并清除该站独立文案。生成内容可能补出不存在的细节，请核对事实再提交。

**模型**　网页生成使用本机 [Ollama](https://docs.ollama.com/api/chat) 的结构化输出。请先安装 Ollama 并准备本地模型，默认使用 `qwen3.5:4b`，也可在启动 Easy GEO 前设置 `$env:EASY_GEO_MODEL` 为已安装的完整模型名。服务仅向 `127.0.0.1:11434` 请求生成，首次调用会尝试启动本机 Ollama，不会自动下载模型。设置 `$env:EASY_GEO_AUTOSTART='0'` 可关闭自动启动。生成读取共用标题、正文、标签和创作说明，合计最多 3500 字。不读取账号会话、视频、图片或文件路径。外部 AI 和手工编辑可直接填写字段，不依赖 Ollama。

**字段**　用 `options` 读取当前版本支持的选项。每个站点和类型有独立的字段、必填项、枚举、长度和写作风格。以下规则同时用于网页、API 预览和发布队列。

- `variants[平台ID]` 中的字段覆盖共用值，未写入的字段继承共用稿。各站只收到自己适用的最终字段。创作说明 `brief` 不会被填进发布页。重试使用任务创建时的版本。
- `owner=ai` 可由 AI 生成。B 站视频支持标题、简介、最多 10 个标签和 30 个分区。CSDN 和掘金支持摘要，掘金还可以指定分类。单独修改共用稿中的分类或分区会覆盖 AI 推荐。
- `owner=setting` 是额外设置。B 站 `biliCover` 可指定第 1 至 5 张系统推荐帧，实际可用数量取决于上传结果。未指定时仅在封面为空时选首张。
- `owner=user` 必须由用户提供，放在请求顶层。模型不会猜测 B 站创作声明和 CSDN 原创确认。`unmanaged` 列出未接入自动操作的站点选项，例如 B 站定时发布、合集和商业推广。选项随适配器发布，平台改版后需要重新核验。

## AI Skill 与命令行

[技能说明](skills/easy-geo/SKILL.md) 与命令行脚本放在同一目录。将整个 `skills/easy-geo` 复制到本机技能目录，例如 `$HOME/.codex/skills/easy-geo`，启动服务后即可使用。示例请求如下。

> 用 $easy-geo 列出 B 站视频投稿选项，再根据我给的简介，分别写抖音、小红书、B 站和快手的文案。先预览，不发布。

> 用 $easy-geo 把我选定的 MP4 发到抖音和小红书，标题用“春日骑行”，正文用“沿江十公里”，分别汇报提交结果。

不使用 AI 也可以在项目目录直接调用命令行。下面的示例只检查状态和参数。

```powershell
npm run geo -- platforms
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

- `GET /api/options?kind=video&platform=bilibili` 列出该站该类型的字段和可选值。两个查询参数都可省略，省略时返回全部匹配结果。
- `POST /api/ai/generate` 接收与草稿相同的请求体，返回 model、draft 和 errors。可附加 `?platform=bilibili` 仅重写已选目标中的一个，其余版本保留。可在登录、上传或选择声明前写稿。响应中的 errors 是发布前待补项。模型输出结构异常会重试一次，失败不会覆盖原稿。
- `GET /api/platforms` 返回平台能力和最近的账号状态。登录用 `POST /api/platforms/:id/login`，轮询 platforms 直至 connected。用 `POST /api/platforms/:id/verify` 检测创作页。用 `DELETE /api/platforms/:id` 移除本机保存的登录状态。
- `POST /api/media` 采用 multipart/form-data 的单个 file 字段。返回 id、kind、name、size。服务端只接受已上传的素材 ID。
- `PUT /api/drafts` 按类型保存一份草稿，`GET /api/drafts` 还原草稿和素材信息。
- `POST /api/check` 仅做本地校验，返回 ok、errors 和各平台最终值 previews。与发布使用相同的请求体。
- `POST /api/jobs` **真实发布**。请求头必须有 `Idempotency-Key`，建议用 UUID。新任务返回 202 和任务对象，同一个键和内容返回已有任务，同一个键和不同内容返回 409。例子见 [动态请求](examples/post.json)。
- `GET /api/jobs/:id` 查询任务，`GET /api/jobs?limit=20&offset=0` 分页。调用 `POST /api/jobs/:id/cancel` 只取消排队项。调用 `POST /api/jobs/:id/retry/:platform` 仅允许重试 failed 或 expired 的目标，会使用该平台当前账号。
- 正文 JSON 包含 kind、platforms、title、body、tags、media、original、category，可选 brief 和 variants。除了动态都要标题，除了视频都要正文。tags 为最多 5 个字符串，B 站视频最多 10 个，不带井号。original 为 CSDN 原创确认，默认为 false。B 站视频必填 biliDeclaration，可选“内容无需标注”“含AI生成内容”“含虚构演绎内容”“内容含营销信息”“个人观点，仅供参考”。暂不支持需要另填来源的转载稿。biliCategory 可填“音乐”等 B 站分区，留空使用平台推荐。掘金 category 可选后端、前端、Android、iOS、人工智能、开发工具、代码人生、阅读。示例中未涉及的可选字段可以省略。

每个任务的 deliveries 独立流转。queued 为排队，preparing 为填写，submitting 为可能已发起提交，accepted 表示识别到平台成功提示或成功页，failed 表示提交前失败，expired 表示需重新登录，unknown 表示提交结果不明，canceled 表示排队期间取消。队列最多同时发布到 3 个不同平台，同一平台串行。服务重启后继续排队项，填写中断标为未提交，提交中断标为待核实。

## 本地数据与开发

- `%USERPROFILE%\.easy-geo\easy-geo.sqlite` 保存账号状态、Windows DPAPI 加密的浏览器会话、草稿、素材索引、任务和结果。应用不接收或保存用户输入的密码或短信验证码。会话仅供本机当前 Windows 用户使用。断开账号不会注销其他设备。
- `%USERPROFILE%\.easy-geo\media` 存放原始上传副本，清空编辑器保留素材文件，便于历史任务重试。文案和素材未加密。注意大文件磁盘占用。
- `%USERPROFILE%\.easy-geo\api-token` 首次运行生成。按单用户受信任电脑设计。请勿将服务通过反向代理或端口转发对外开放。
- `npm run build` 检查 TypeScript 并构建前端，`npm test` 使用临时数据库、离线模拟站点和本机浏览器，不会向真实平台发布。另可执行 `npm run probe` 检测各站公开登录入口，它需要联网，使用全新隔离会话。
- 新增平台时在 `src/catalog.ts` 注册支持类型，在 `src/options.ts` 配置可填字段和风格，在 `src/platforms/` 中新增模块并从 `index.ts` 注册。提交类按钮首次可能产生外部写入前必须记录 submitting。为适配器补充离线测试，再以获准使用的真实账号和内容独立验收。

平台图标取自对应站点公开的 favicon 或应用图标，仅用于在工作台中识别平台。Easy GEO 与所列平台没有隶属关系。
