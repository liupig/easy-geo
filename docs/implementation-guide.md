# Easy GEO v0.2–v0.4 实施指南

> 历史方案。当前版本专注于上传、平台校验和发布回执。内容创作交由外部工具完成，现行用法见[使用说明](../README.zh-CN.md)。

2026-12-26 · 供产品设计、开发和验收使用 · [产品路线图](product-roadmap.md) · [同类产品调研](github-publishing-tools.md) · [当前功能](../README.zh-CN.md)

**先做一条能追溯的发布记录，再围绕这条记录建内容库和发布日历。** 从一个作品链接出发，应该能查到当时的稿件版本、目标账号和投稿证据。

本文保留调研时的基线和原始验收目标，便于回看方案取舍。当前实现、实际字段、用户入口与已知限制以[架构设计和模块文档](architecture.md)为准。代码示例用于约定输入输出，不会触发实际发布。

| 版本 | 用户最终能做什么 | 第一条可演示的流程 | 建议先读的参考 |
| --- | --- | --- | --- |
| [v0.2 发布核实](#v02) | 查看投稿凭据，遇到断线能查回原稿 | B 站视频取得作品 ID，公众号返回草稿，Buffer 延迟返回链接 | [MultiPublish 标题核对][mp]、[Buffer 帖子字段][post] |
| [v0.3 内容与改稿](#v03) | 一份材料衍生多种内容，修改其中一版不影响其他版本 | 带图 Markdown 生成技术文章、公众号草稿和小红书笔记 | [Wechatsync 图片转存][img]、[COSE 公众号编辑器][cose] |
| [v0.4 多账号与日历](#v04) | 给不同账号分别排期，知道由谁执行，能改期、撤销和核实 | 同平台两账号分别由本机和远端执行 | [AiToEarn 日历][calendar]、[麦田调度][schedule]、[Buffer 排期][buffer-schedule] |

## 先对齐现状和数据关系

当前 [平台注册表](../src/platforms/index.ts) 包含 **17 个国内站点和 12 个海外渠道**。国内用浏览器操作，海外通过 [Buffer](overseas.md) 发送，公众号文章仅存草稿。现有 README 记录了四站真实账号的 720P 视频上传测试，未完成最终投稿验收。海外渠道使用模拟接口验证。开发时应分别标注入口可达、离线模拟通过、真实上传、真实存稿、真实投稿、公开可见及验证日期。

### 用一条内容串起三个版本

假设产品作者准备了“离线导出 SRT”这次更新的说明、录屏和截图。

- **选题**把这批素材及其来源放在一起。一个选题可以同时有视频、文章、图文和动态。
- **稿件版本**固定某次编辑的内容。第 3 版已发到 B 站，之后的第 4 版不能改写那次历史。
- **投递目标**是一次操作中某个具体账号收到的一份定稿。即使用户只按了一次按钮，知乎投稿和公众号存稿仍要分别记录、分别核实。
- **执行尝试**记录每次执行的时间和结果。提交前失败可以再试，原来的失败记录仍保留。
- **外部作品**保存平台给出的作品 ID、链接、时间、可见性。一个目标可能暂时没有链接，或先产生草稿再由用户手动发表。

### 先解决三个容易返工的地方

| 当前代码 | 建议调整 | 为什么现在做 |
| --- | --- | --- |
| [Store](../src/store.ts) 用 `(job, platform)` 标识投递，`accounts.id` 直接使用平台 ID | v0.2 用附表为每条投递分配稳定 `deliveryId`，冻结当时可核实的账号身份，未知身份留空 | 后续补链接、查证据、核对回执都按同一标识进行，不能把今天的账号填到旧记录上 |
| [Queue.pump](../src/queue.ts) 执行时才调用 `resolved` 合并稿件 | 创建任务时保存各站最终字段、素材顺序、平台动作、账号与适配器版本。执行前重新校验，发现影响用户选择的变化就暂停 | 改稿、升级或换号后，不能悄悄改变已经确认的内容 |
| [Store.create / save](../src/store.ts) 有未写列名的 `INSERT ... VALUES`，旧库以 WAL 运行 | 优先新增附表。改原表前把写入语句改成显式列名，建立有版本的数据库迁移和恢复测试 | 只加一列也可能使旧写入语句失效。数据库迁移与真实发稿应分开验证 |

<a id="v02"></a>

## v0.2　把发布结果查清楚

**用户问题**　点了发布后突然断网，平台到底收到没有？应当继续等、去哪里看，还是可以再发？

### 1. 记录页给出结论和下一步

在 [发布记录界面](../web/app.tsx) 增加“待处理”筛选。列表按目标显示账号、实际动作、当前结果、最新证据时间和下一步。展开后显示确认时的定稿、执行时间线、回执来源及作品入口。下表是界面示例。

| 目标 | 展示给用户的结论 | 可执行的操作 |
| --- | --- | --- |
| B 站 · 教程号 | 已接收，有作品编号，审核结果未知 | 复制编号、查看创作后台、刷新作品状态 |
| 公众号 · 产品周报 | 草稿已保存，尚未发表 | 打开草稿箱、补录已发表链接 |
| 抖音 · 主号 | 提交后断线，暂时不知道结果 | 核实原稿、打开作品管理、记录人工核实结果。隐藏直接重试 |
| YouTube · 英文号 | Buffer 已建稿，正在发送 | 查原稿件状态，显示上次查询时间 |
| 知乎 · 作者号 | 登录失效，尚未提交 | 重新登录、核对身份、仅重试此目标 |

“本地预览”只校验数据。“上传试填”会把材料发往外部，部分平台还会自动保存编辑内容。把两者做成独立按钮。只有适配器能保证停在最终动作之前，才开放试填。人工接管时保留可见窗口，并提示用户自行核对。不能把试填当作一次投稿回执。

### 2. 保留现有状态，再增加独立的证据

[现有状态](../src/catalog.ts)已经能描述队列与投递结果。继续让 `state` 回答“这次操作执行到哪一步”。审核、可见性和链接单独存储，避免把“有链接”“平台已接收”“任何人可见”混成一个结果。

| 状态或事实 | 何时写入 | 后续规则 |
| --- | --- | --- |
| `queued → preparing` | 任务入队，随后取得目标执行权 | 只允许取消仍在排队的目标。上传了素材不表示已发稿 |
| `submitting` | 在第一次可能存稿、投稿或创建远端稿件的动作**之前**持久化 | 数据库写入失败就停止外部动作。崩溃恢复后按待核实处理 |
| `failed / expired` | 已确认没有产生投稿，或提交前登录失效 | 修复原因并核对账号后允许单目标重试。创建请求被明确拒绝可沿用现有 `Refused` 分支 |
| `unknown` | 提交后断线、回执矛盾，或无法确认创建结果 | 只读核实。查不到、超时、查询无权限都不能证明没有投稿 |
| `drafted` | 收到本次平台存稿的明确回执 | 之后若人工发表，另关联作品证据，保留原来的存稿事实 |
| `forwarded` | Buffer 给出匹配的稿件 ID，状态尚在处理中 | 保留其子状态和原 ID。只查询同一条记录，不再创建 |
| `accepted / rejected` | 浏览器确认投稿成功，或 Buffer 返回 `sent / error` | 已接收继续查链接。远端发送失败需核实原记录，禁止当作提交前失败自动重发 |
| 审核与可见性 | 新增 `reviewStatus` 和 `visibility`，均允许未知 | 审核中、审核未通过、仅自己可见、公开可见分别记录。将来下架也不抹掉原回执 |

建议增加三张表，保留现有 `jobs`、`deliveries` 和 `buffer_posts` 作为兼容入口。

| 表 | 最少字段及约束 |
| --- | --- |
| `delivery_meta` | `delivery_id` 主键，`(job, platform)` 唯一并引用原投递，`account_ref`、`identity_snapshot`、`mode`、`payload_json`、`adapter_version`、`revision_id`、`version`。身份快照只存允许展示的标识 |
| `delivery_events` | `id, delivery_id, attempt, kind, source, occurred_at, recorded_at, evidence_key, detail_json`。按投递与证据键去重，区分平台回执、界面提示、人工记录。更正用新事件保留历史 |
| `publications` | `id, delivery_id, provider, platform, remote_post_id, platform_work_id, public_url, published_at, review_status, visibility, verified_at, source`。远端稿件 ID、平台作品 ID 和草稿 ID 分别标明类型，均可暂缺 |

管理后台入口通过注册表生成。不要把登录后带令牌的编辑网址、完整请求响应、Cookie、密钥或未脱敏截图存到回执。作品链接只接受与目标匹配的 HTTPS 域名和作品路径，管理链接与公开链接分列。手工输入的地址先标“人工提供”，不能用任意输入网址触发后台抓取。

### 3. 国内浏览器和 Buffer 分两条路径实现

**国内先做 B 站和抖音。** [videoChecks.ts](../src/platforms/videoChecks.ts) 的 `videoResult` 已检查 B 站的 `bvid/aid` 与抖音的作品编号，但成功时只返回 `{ ok: true }`。现有 [publishPage](../src/browser.ts) 还会让页面提示与网络回执竞争，提示先到时可能拿不到稍后返回的编号。

1. 让 `videoResult` 返回结构化证据，保留原有来源、请求类型和业务结果校验。长数字 ID 从原始文本按字符串无损读取。若解析后已经超出安全整数范围，放弃该 ID，不能四舍五入后拼链接。
2. 在点击前注册本次监听。让 `observeVideo` 把证据交给队列，页面成功提示先到时保留一个有上限的补充观察窗口。若没有编号仍可保留有效的接收提示，后续再查链接。若明确失败与成功提示冲突，转入待核实。
3. 将 `Driver.publish` 的返回值从单独的会话快照扩展为包含会话和回执的对象。证据到达即可入库，刷新登录态失败不应抹掉已收到的作品 ID。其他平台先沿用 [receipt](../src/platforms/tools.ts) 的成功页或提示识别。
4. 每站按能力实现只读查询。先按原账号和作品 ID 精确查找。只有标题、封面、时长或相近时间时列出候选，用户确认后再关联。暂不支持查询的站点直接打开官方作品管理入口。公众号沿用[专用草稿回执](../src/platforms/wechat.ts)。

**海外先扩展现有查询。** [BufferClient.sync](../src/buffer.ts) 目前只读取 `id channelId status`。[Buffer Post 类型][post]还提供 `externalLink`、`dueAt`、`sentAt` 和 `allowedActions`。优先在查回执时读取这些字段，避免把可选信息查询失败扩大成发布失败。

```graphql
query ReadDelivery($input: PostInput!) {
  post(input: $input) {
    id
    channelId
    status
    externalLink
    dueAt
    sentAt
    allowedActions
  }
}
```

- 使用已保存的 Buffer 稿件 ID 与原渠道查询。校验 ID、渠道和当前连接，沿用 [Buffer 状态定义][post-status]。收到 `sent` 但 `externalLink` 为空时显示“已发送，链接待补”，允许对已接收目标补查。当前 `Queue.sync` 仅接受 `forwarded`，要相应扩展或复用下方的新核实入口。
- 若首次创建时丢失响应，连稿件 ID 都没有，按原渠道和时间窄范围查候选或打开 Buffer 后台，由本人确认。不能调用第二次 `createPost` 来试探。
- 查询失败记录错误和下一次可查时间，保留上次有效结果。按 [GraphQL 错误说明][buffer-errors]处理 HTTP 200 内的业务错误。遇到 429 遵守 [Retry-After][limits]，多次未取得新信息后停止自动轮询，保留手动查询。

### 4. 核实、重试和重复投稿保护

新增接口均沿用本机鉴权。命令行和 Skill 调用同一服务。核实接口可以更新本地证据，不能创建、修改或删除平台内容。

| 建议接口 | 行为 |
| --- | --- |
| `GET /api/deliveries/:id` | 读本地定稿、事件、作品、可执行动作，默认不联网 |
| `POST /api/deliveries/:id/reconcile` | 在原账号下只读查询，返回已匹配、候选、无结果、需登录或不支持。重复核实不新增投稿 |
| `POST /api/deliveries/:id/resolve` | 保存人工核实结论、依据和记录版本。出现并发变更返回 409，要求刷新。人工确认未提交后需再单独点击重试 |
| `POST /api/jobs/:id/retry/:platform` | 保留现有接口，增加原身份核对。重登后无法确认同一账号就停下。明确改用另一账号时新建目标并重新确认 |

请求编号防住同一次请求重放。针对换了编号再次点发布，额外比较当前账号、动作、定稿和有序素材内容摘要。对仍在运行或待核实的同一目标优先打开原记录。近期已接收或已存稿的相同内容提示用户，确有重发意图时记录原因及原任务。不同账号、不同操作分别判断。同一批里其他成功目标不受影响。

在 [Store](../src/store.ts) 的短事务里完成查重、条件更新和事件追加。外部调用放在事务之外。恢复执行权与重新投稿分开处理，任何已跨过 `submitting` 的任务都要先核实。浏览器和远端平台无法与本机 SQLite 共同提交事务，因此不能承诺跨平台永远只提交一次。

### 5. 参考与验收

- [MultiPublish 的标题匹配][mp]展示同前缀旧稿造成的误判。[麦田的发布锁][lock]展示手工入口和后台入口如何争用同一期任务。借鉴两者时保留“身份不明先暂停”的限制。
- [PostBot #6][postbot]适合转成“打开窗口但正文未写入”的用例。[AiToEarn #626][receipt-issue]适合转成“本地记录与平台作品无法对应”的用例。

| 用例 | 测试安排 | 应观察到的结果 |
| --- | --- | --- |
| R1 | 同编号连点两次，再用同编号改正文 | 同内容只创建一个任务，变更内容返回 409 |
| R2 | 模拟作品已创建、回执丢失，重启服务后连续核实两次 | 投稿调用总计 1 次，查回同一作品。查不到时保持待核实 |
| R3 | 同账号两条同标题旧稿，另有一个账号标题也相同 | 不自动关联旧稿，不显示其他账号的记录 |
| R4 | 成功提示先到、长编号稍后到，另测编号缺失与业务错误 | 完整保存可验证的原始编号，不编造链接，冲突需核实 |
| R5 | 同批公众号存稿和知乎投稿，另测 Buffer 依次返回排队、已发无链接、已发有链接 | 存稿与投稿分开计数。补查只补链接，不改变原稿、不重复发送 |

<a id="v03"></a>

## v0.3　内容库、AI 改稿、图片与文章排版

**用户问题**　同一篇教程要投多个站，改了公众号的开头，怎么保证掘金的代码没变、小红书图片也没丢？

### 1. 从每种类型一份草稿升级到多稿件

[现有草稿](../src/store.ts) 按 `kind` 覆盖保存。[写稿页](../web/Writer.tsx) 已支持单站重写、编辑和应用。保留“快速发布”，新加“存入内容库”和“从现有版本新建”。内容库按选题展示原材料、不同形式的稿件、已采用版本和对应作品。支持按标题、标签、平台、时间和状态查找。

| 建议表 | 保存内容 | 必须满足的约束 |
| --- | --- | --- |
| `topics` | 选题名、简介、来源、需保留的事实与禁用表达 | 一项事实能指回一份材料。事实变更后提示哪些衍生稿仍在使用旧值 |
| `documents` | `topic_id, kind, title, head_revision_id, archived_at` | 允许同一选题多篇同类型稿件。归档不删除历史发布记录 |
| `revisions` | `document_id, parent_id, source_revision_id, platform, payload, locked_paths, created_at` | 已确认的版本只读。共用稿和单站稿有明确来源，恢复旧稿时创建新版本 |
| `revision_media` | 版本、素材 ID、用途、顺序、替代文字、裁剪参数 | 区分视频源、平台封面、图片笔记和正文插图。原件始终保留 |
| `asset_mappings` | 平台、账号、素材版本、用途、远端素材 ID、有效期 | 限原账号和适配器允许的场景复用。链接失效时重新上传，禁止跨账号混用 |

**旧数据迁移。** 每个已有的非空 `drafts.kind` 建一份“导入的本地草稿”，原 JSON 和素材 ID 原样保留。旧 `GET/PUT /api/drafts` 只指向每种类型的快捷草稿，不能覆盖用户正在编辑的任意一篇内容库稿件。历史 `jobs.draft` 保持原样，不能用新规则重新生成历史定稿。

**并发编辑。** 网页与 Skill 都提交 `baseRevisionId`。保存时用当前版本号做条件更新，冲突返回 409 和最新版本，允许对比或另存。自动保存只写工作副本，用户应用改稿、明确保存或发起发布时形成持久版本。清理素材先列出所有引用，包括待核实任务和未来计划，仍被引用的文件不删除。

### 2. AI 只提出差异，用户决定是否采用

1. 在 [字段定义](../src/platforms/definition.ts) 保留 `owner=ai / setting / user` 分工。先从输入去除账号、凭据、未选平台、未授权素材。旧版本机生成器（已移除） 只读文字，合计上限 3,500 字。长文先提示分段，按标题与段落拆块，代码、表格和引用整体保留，禁止静默截断。
2. 在内容库给产品名、版本号、数字、链接、代码块和人工确认段落设置锁定项。锁定分两种，整段锁定要求原文不变，事实锁定要求数值和单位不变。若某站不允许保留指定链接，不自动删除，列为待处理冲突。
3. 从平台选项动态生成允许修改的字段。沿用 [Ollama 结构化输出][ollama] 和 Zod 校验，让模型只返回目标站的候选字段。服务端核对允许的字段、锁定项、长度、分类、标签和声明。模型输出无法直接修改发布账号、排期或执行任何操作。
4. 将候选稿与原稿逐段对照，标记新增的数字、名称与未经确认的事实。守住锁定项后仍需本人判断语义是否准确。提供“采用本段”“保留原稿”“只重写选中段落”。响应到达时若用户已编辑，保留候选，禁止自动覆盖。
5. 应用后重新调用现有 `POST /api/check`。发布时引用不可变的定稿和素材版本。未采用的生成结果不改变现有草稿。未安装模型时仍能手工编辑或通过 Skill 交稿。

建议把以下结构作为单站改稿的候选结果示例。`changes` 只允许列出该站可改的字段。实际发布的请求继续由服务端从已确认版本构造。

```json
{
  "baseRevisionId": "rev-003",
  "platform": "xiaohongshu",
  "lockedFacts": ["Windows", "SRT", "离线导出"],
  "lockedPaths": ["body.steps.2"],
  "changes": [{"path": "title", "value": "Windows 上如何离线导出 SRT 字幕"}]
}
```

### 3. 文章转换按目标编辑器处理

每个适配器声明接受 Markdown、富文本或纯文本，是否允许正文插图、表格、代码和替代图片。用一篇固定文章贯穿解析、预览、真实填入和回读。**第一批只选掘金和公众号**，先把 Markdown 与富文本草稿两种差异做清楚，验证后逐站扩展。

| 目标 | 建议处理方式 | 投稿前必须看见的结果 |
| --- | --- | --- |
| 掘金、CSDN 等 Markdown 编辑器 | 用语法树定位图片与引用，按原文位置替换真实图片地址。其他内容尽量保留原始 Markdown | 代码围栏、缩进、内联表达式和普通链接不变。代码里的 `![例子](a.png)` 不会触发上传 |
| 公众号等富文本编辑器 | 解析段落、图片、代码与表格，生成经过清理的 HTML。按站点允许的方式插入并回读，再存草稿 | 标题和正文没有写反，插图数量和顺序一致，排版降级有提示。存稿后仍由本人发表 |
| 只支持纯文本的编辑器 | 保留段落和编号，表格可转列表，复杂图表可导出为图或交给用户手工处理 | 对照预览标出具体丢失项。必需图片不可保留时暂停，不静默丢图 |

**图片处理顺序**

1. 本地解析出第几段、第几张图、来源和替代文字。默认仅解析本机已导入素材。远程图先列出域名和数量，经明确操作再导入。下载限制大小、类型、超时和跳转地址，拒绝本机服务、内网与带凭据的资源地址。
2. 本地预览使用临时本机地址。向目标平台转存属于外部写入，用户确认后再执行。按目标账号上传并核对回执，失败定位到具体插图，只重试缺失项。任何临时地址均不得进入远端最终正文。
3. Markdown 路径参考 [Wechatsync 转存源码][img]。富文本路径可评估 [remark-gfm][gfm]、[remark-rehype][rehype] 与 [rehype-sanitize][sanitize]，保留安全标签与属性。对不支持的流程图，在隔离环境中渲染成静态图片，失败时保留源代码并提示。参考 [Mermaid 缺图案例][mermaid-issue]。
4. 沿用 [fillArticle](../src/platforms/article.ts) 的非空编辑器保护。标题和正文节点需分别识别，参考 [COSE 的实现][cose]。回读段落、代码块、图片和关键链接，按实际编辑器允许的空白差异比较。提交之前完成检查，不能通过发布来试验排版。

### 4. 视频封面和图文素材

- 在原素材上保存裁剪区域与焦点，按目标生成不同尺寸的副本。可评估 [Sharp 的裁剪和缩放][sharp]。界面参考 [auto-upload 的封面编辑页][cover]，提供手动移动、缩放、标题安全区和恢复原图。
- 视频优先支持用户上传封面和平台已有的推荐帧。需要本机抽帧时再接入 [FFmpeg][ffmpeg]，独立进程处理，缺少组件不阻断现有路径。图文支持排序、逐图替换和平台数量预检。
- 在 [平台字段](../src/platforms/definition.ts) 增加按类型的封面与比例能力。当前顶层 `cover` 有特定平台语义，不能直接广播给全部站点。将新封面绑定到目标版本，不支持上传自定义封面时说明实际采用的规则。

### 5. 交付与验收

建议新增 `POST /api/topics`、`POST /api/documents/:id/revisions`、`POST /api/revisions/:id/suggest` 和 `POST /api/revisions/:id/preview`。预览返回各站预期正文、图片清单、格式变化、缺项与阻断原因。不要把外部图片转存放进预览接口。

| 用例 | 操作与通过条件 |
| --- | --- |
| C1 | 导入旧草稿，按同一类型再建两篇稿，重启后各自存在。重复迁移不生成副本 |
| C2 | 模型尝试改动锁定数字或原创声明，服务端拒绝相关变更。只重写小红书时其他版本逐字段不变 |
| C3 | 一篇技术稿包含两张同源图、一张独立图、一个代码示例、表格和流程图。最终保留三个真实图片位置，代码中的假图片不上传，流程图单列处理结果 |
| C4 | 模拟第二个素材上传失败、正文编辑器已有草稿、生成途中手工改稿。三种情况都保留已确认内容，不触发投稿 |
| C5 | 同一视频分别配置两个封面，检查实际传入各适配器的文件。删除原件时，系统列出已引用的版本与计划 |

<a id="v04"></a>

## v0.4　多账号、定时发布与日历

**用户问题**　主号和副号要在不同时间发不同版本。电脑休眠或有人换了账号，系统会不会错过时间、发错人、发两遍？

### 1. 先把账号与平台拆开

目前 [账号表](../src/store.ts) 用平台 ID 标识单个账号，[队列](../src/queue.ts) 的 `busy` 也按平台互斥。先保留每个平台串行、全局最多三个目标的调度策略。允许多账号不代表必须让同站多个会话同时发布。

| 新对象 | 建议字段和约束 |
| --- | --- |
| `account_profiles` | `account_id, platform, provider, display_name, remote_identity, state, generation, session_cipher, verified_at`。内部 ID 稳定，登录凭据单独加密。昵称可变，不能当唯一标识 |
| `account_groups / group_members` | 保存常用组合。确认发布时展开成明确的账号清单，修改组成员不改变已经确认的计划 |
| `dispatches / dispatch_items` | 一次用户确认生成一个批次，每个目标分别冻结 `account_id, revision_id, mode, destination, payload, schedule_id`。批次内目标 ID 唯一 |
| `schedules` | `item_id, executor, local_time, time_zone, due_at_utc, remote_due_at, remote_id, state, version, last_checked_at`。索引 `(state, due_at_utc)`，一个目标只允许一个生效中的计划 |

**账号验证与迁移**

- 国内每个账号用独立的 [Playwright BrowserContext][contexts]，复用 [本机会话保护](../src/session.ts)。登录验证、上传前与最终提交前比较可获得的稳定账号标识。不能可靠识别时要求本人核对，关闭该账号无人值守执行能力。
- Buffer 绑定组织、渠道和目标类型，Pinterest 再冻结画板。重新连接后验证与原目标一致。密钥、完整会话和个人登录地址不进入任务、模型输入、浏览器页面响应或调试记录。
- 每个已连接的旧平台账号迁出一条关联记录。保留原会话加密数据与当前登录代次。历史任务只有在有可靠证据时绑定，其他标为“历史账号未确认”。注销、重新登录、账号失效不能让旧计划切到另一个账号。
- 旧接口只传平台 ID 时，若有多个候选账号且没有明确选择，返回 409 和可选账号的非敏感信息。不可默认拿第一个。恢复旧计划要求原账号身份核对通过。

**兼容一次任务同一平台只能出现一次的约束。** 新批次将每个账号目标拆成独立子任务，同站两账号仍可复用旧的 `(job, platform)` 主键。每个子任务只携带自身的平台和版本，队列凭 `delivery_meta.account_ref` 查账号。旧单账号请求可继续走 `POST /api/jobs`。历史页按批次聚合，详情和重试精确到目标。

### 2. 区分两种定时执行方式

| 行为 | 本机到点执行 | 平台或 Buffer 预约 |
| --- | --- | --- |
| 确认计划时 | 仅在本机保存计划与定稿，不创建能立即执行的 `queued` 任务 | 现在就会上传素材并创建远端预约。确认界面明确披露这一点 |
| 电脑关机 | 本机无法按时提交，恢复时检查是否错过 | 远端已确认的自动预约可由对方执行，本机稍后查回执 |
| 到达计划时间 | 领取目标，校验账号、素材与声明，再入现有队列 | 只查询原预约，不能再提交一遍 |
| 修改与取消 | 服务端校验版本和状态后更新。若已提交，转入核实 | 按原预约 ID 和允许的操作修改或取消，收到确切结果后才更新本地状态 |
| 第一批范围 | 先支持身份可核验的即时发布路径 | 优先验证 Buffer 明确支持的自动排期。国内原生预约逐站验收后开启 |

例如同一海外平台有甲、乙两个账号。甲选择由本机 18 点触发 `shareNow`，乙选择提交时让 Buffer 预约 19 点。确认页写明“现在上传 1 份，18 点本机再上传 1 份”。不能因为两者都在日历上就把甲标为已预约。

### 3. 本机调度要经得起休眠、重启和竞态

**时间约定。** 保存用户输入的当地时间、IANA 时区和换算后的 UTC 时刻，另存远端回读时间。比如 `2027-01-15 18:00 Asia/Shanghai` 对应 `2027-01-15T10:00:00Z`。后端负责换算，显示层显式格式化。夏令时跳过的本地时间要求重选，重复的时间要求选择偏移。参考 [Temporal 时区消歧][temporal]，在项目支持的 Node 版本里验证可用性，必要时引入兼容库。

**建议的调度过程**

1. 只有本机服务执行调度，网页只展示结果。启动、定时扫描、睡眠唤醒后都从 SQLite 查到期计划。初始可每 30 秒检查一次，测试使用注入时钟，不实等。
2. 用短事务按 `item_id + version + state` 领取计划，重新检查时间。若已经取消、改期或被其他执行者领取，影响行数为零，直接退出。同一事务创建唯一子任务并关联计划，提交后再启动队列。不要在事务里打开浏览器、上传或请求远端。
3. 每个目标使用持久且唯一的业务请求编号。重复扫描、重启后继续查同一条任务。已有 `Store.create` 自行开启事务，实施时先抽出可复用的事务内插入函数，避免嵌套 `BEGIN`。
4. 执行前再次检查迟到时间、账号代次和目标版本。建议初始允许最多迟到 5 分钟，超过后标“已错过”，等用户选择改期或立即执行。宽限值是产品建议，需在确认页可见。遇到登录失效、验证码、素材被改动或必填项变化时暂停。
5. 若处于 `submitting` 时进程中断，按 v0.2 规则转待核实。若预约已经创建，即使本机计划记录损坏，也先查原预约。不能凭超时自动再建一条。

参考 [麦田的持久调度期限][schedule] 和 [AiToEarn 的任务扫描与超时处理][scheduler]。Easy GEO 继续使用现有 SQLite 就能实现首版。超过本机单进程范围后，再依据实际并发量决定是否需要其他队列服务。

### 4. Buffer 排期与日历交互

当前 [Buffer 发布函数](../src/buffer.ts) 固定立即发送。按 [排期指南][buffer-schedule]，将新计划转换为以下输入片段。其他文案、素材和各站必填项仍按原适配器构造。

```json
{
  "channelId": "example-channel",
  "mode": "customScheduled",
  "schedulingType": "automatic",
  "dueAt": "2027-01-15T10:00:00.000Z"
}
```

- 创建后核对原渠道、稿件 ID、`status` 和 `dueAt`。按绝对时间比较，不直接比较本地化的时间字符串。计划 18 点却回读到 8 点时突出显示两者，停止自动补救并提供原预约入口。可将 [AiToEarn #624][time-issue] 作为测试样本。
- 日历先做列表、周视图、按账号过滤和时区选择，再做月视图与拖动。每个事件展示账号、封面、执行方、计划时间、远端时间和当前状态。日历依赖后端数据，浏览器刷新不产生新的调度任务。
- 拖动时先展示更改前后时间。服务端使用 `expectedVersion` 防止两个窗口相互覆盖。远端操作根据 [允许的动作][actions] 和 [编辑参数][edit] 决定。无权限就跳转官方管理入口。清空 `dueAt` 不能作为取消成功的依据。
- 远端改期失败时恢复原位置，超时则标“改期待核实”，保留原时间和请求的新时间。撤销也是独立操作，失败时仍提示可能照常发出。撤销预约和删除已发布作品要严格分开。参考 [AiToEarn 日历数据更新][calendar]、[FullCalendar 拖动回滚][drop] 和[时区配置][timezone]。

### 5. 交付与验收

建议增加 `GET /api/accounts`、`POST /api/dispatches/preview`、`POST /api/dispatches`、`GET /api/schedules?from=…&to=…`、`PATCH /api/schedules/:id` 和 `POST /api/schedules/:id/cancel`。预览只输出展开后的账号、动作、执行方和费用或外发提示。正式确认需要请求编号和预览版本，旧预览已失效就返回冲突并重新确认。

| 用例 | 操作与通过条件 |
| --- | --- |
| S1 | 同平台两个账号分别发不同版本。切换默认账号、改账号组、重登其他身份后，原计划仍指向原账号或暂停 |
| S2 | 模拟两次并发扫描、服务启动与网页刷新，只有一个子任务。取消与领取同时发生时由条件更新决定结果，不出现“已取消但仍悄悄发出” |
| S3 | 北京 18 点、跨午夜、电脑时区改变、夏令时重复和不存在的时间。每个有效输入有唯一时刻，无效时间需用户处理 |
| S4 | 电脑休眠 30 分钟后恢复。本机错过的任务不自动补发，远端已预约的任务只查状态 |
| S5 | 模拟远端改期失败、取消请求超时、预约时间偏差及两个窗口同时拖动。日历保留已知事实和冲突提示，未创建第二份远端稿件 |

## 建议按七个可独立验收的改动交付

| 顺序 | 改动范围 | 主要落点 | 合并前看什么 |
| --- | --- | --- | --- |
| 01 | 为投递分配稳定 ID，冻结定稿，新增证据和迁移 | [store.ts](../src/store.ts)、[catalog.ts](../src/catalog.ts) | 老库能启动、重复迁移安全、已有请求可找回 |
| 02 | B 站与抖音保留作品编号，公众号保留草稿证据，Buffer 补链接 | [videoChecks.ts](../src/platforms/videoChecks.ts)、[browser.ts](../src/browser.ts)、[buffer.ts](../src/buffer.ts) | 处理先后顺序、长 ID、链接延迟、状态冲突 |
| 03 | 记录页、核实、人工确认和防重 | [queue.ts](../src/queue.ts)、[server.ts](../src/server.ts)、[app.tsx](../web/app.tsx)、[Skill](../skills/easy-geo/SKILL.md) | R1–R5。完成后可单独发布 v0.2 |
| 04 | 内容库、多稿与修订历史 | [store.ts](../src/store.ts)、[Writer.tsx](../web/Writer.tsx) | C1、C4，旧快捷草稿与新内容库互不覆盖 |
| 05 | AI 差异、文章与图片转换、封面 | 旧版本机生成器（已移除）、[article.ts](../src/platforms/article.ts)、[shared.ts](../src/shared.ts) | C2–C5，并用真实空白编辑器验证图文顺序 |
| 06 | 账号身份与多目标批次 | [session.ts](../src/session.ts)、[Platforms.tsx](../web/Platforms.tsx)、[BufferConnection.tsx](../web/BufferConnection.tsx) | S1，两账号互不串用，旧接口遇到歧义停止 |
| 07 | 到期领取、远端预约与日历 | [queue.ts](../src/queue.ts)、[buffer.ts](../src/buffer.ts)，新增调度模块和日历视图 | S2–S5，恢复后无重复执行 |

### 每次升级的检查清单

- [ ] 先用临时库演练迁移，参考 [SQLite 在线备份][backup]、[表结构迁移][alter]和[事务说明][txn]。迁移前暂停领取新任务，备份一致的数据库和关联素材，保留迁移版本。校验行数、外键、历史 ID、待核实记录和素材可读性。重复启动不重复迁移。
- [ ] 迁移失败时禁止启动发布队列。恢复备份前检查备份之后可能发生的外部操作，隔离无法确认的目标，防止旧库把已提交任务当作排队任务重放。
- [ ] 每个新增平台能力同步更新网页、`/api/options`、`/api/check`、[命令行](../skills/easy-geo/scripts/geo.mjs) 和 Skill 说明。校验和生成都不能触发平台写入。新增可选能力逐站打开，未验证的能力显示限制和人工入口。
- [ ] 离线用例使用临时数据库，在项目根目录运行 `npm run build`、`npm test`。优先扩展 [服务与恢复](../test/service.test.ts)、[视频回执](../test/videoChecks.test.ts)、[海外模拟](../test/overseas.test.ts)、[写稿](../test/ai.test.ts)、[分发](../test/distribution.test.ts) 和 [界面](../test/ui.test.ts)。浏览器页面时钟和后端调度时钟分别控制。
- [ ] 真实站点验证单独记录账号代称、平台、内容类型、动作、适配器版本、时间、证据和限制。分清试填、存草稿、正式投稿和公开可见的授权范围。只做了模拟的组合继续标为模拟通过。

## 如何使用参考资料

正文中的开源实现链接尽量固定到调研时的提交，方便复查。借鉴交互、错误处理和测试方法时，要核对依赖与许可。外部接口的可用字段、授权、频率及套餐限制以接入时的官方文档和账号实测为准。社区反馈用于设计回归用例，不能当作整体成功率。本文未使用真实账号发稿、预约或调用付费采集服务。

[mp]: https://github.com/whut09/MultiPublish/blob/226d488eff69d6d4ae9cbc86c1b22e9ca5aa43ea/src/main/publish-verification.ts
[lock]: https://github.com/CzzzzzzJ/mdldm-maitian/blob/f8771b6bdbcdbd6f864e70fee93df1ba2c9ddaf1/src/publish-lock.mjs
[published]: https://github.com/CzzzzzzJ/mdldm-maitian/blob/f8771b6bdbcdbd6f864e70fee93df1ba2c9ddaf1/docs/platform-published-at.md
[schedule]: https://github.com/CzzzzzzJ/mdldm-maitian/blob/f8771b6bdbcdbd6f864e70fee93df1ba2c9ddaf1/src/schedule-runtime.mjs
[img]: https://github.com/wechatsync/Wechatsync/blob/f6ff0b05675a532f5e9b6dbb24d29cb6d7d19e3b/packages/core/src/lib/markdown-image-upload.ts
[cose]: https://github.com/doocs/cose/blob/537288e43f680e1be931fdb6b95f146ca1221a85/packages/core/src/platforms/wechat.js
[scheduler]: https://github.com/yikart/AiToEarn/blob/625d43846ee5e1315e1177f166c9084540d075ee/project/aitoearn-backend/apps/aitoearn-server/src/core/channels/publish/scheduler/publish.scheduler.ts
[calendar]: https://github.com/yikart/AiToEarn/blob/625d43846ee5e1315e1177f166c9084540d075ee/project/aitoearn-web/src/app/%5Blng%5D/accounts/components/CalendarTiming/useCalendarTiming.ts
[cover]: https://github.com/s840207702/auto-upload/blob/d86921a3bbc65dc22ba7e031a93f04c2d5ff4faf/frontend/src/views/CoverGenerator.vue
[postbot]: https://github.com/gitcoffee-os/postbot/issues/6
[receipt-issue]: https://github.com/yikart/AiToEarn/issues/626
[time-issue]: https://github.com/yikart/AiToEarn/issues/624
[mermaid-issue]: https://github.com/wechatsync/Wechatsync/issues/240
[post]: https://developers.buffer.com/types/Post.html
[post-status]: https://developers.buffer.com/types/PostStatus.html
[buffer-schedule]: https://developers.buffer.com/guides/posts-and-scheduling.html
[buffer-errors]: https://developers.buffer.com/guides/error-handling.html
[limits]: https://developers.buffer.com/guides/api-limits.html
[actions]: https://developers.buffer.com/types/PostAction.html
[edit]: https://developers.buffer.com/types/EditPostInput.html
[ollama]: https://docs.ollama.com/capabilities/structured-outputs
[gfm]: https://github.com/remarkjs/remark-gfm
[rehype]: https://github.com/remarkjs/remark-rehype
[sanitize]: https://github.com/rehypejs/rehype-sanitize
[sharp]: https://sharp.pixelplumbing.com/api-resize/
[ffmpeg]: https://ffmpeg.org/ffmpeg-filters.html
[contexts]: https://playwright.dev/docs/browser-contexts
[temporal]: https://tc39.es/proposal-temporal/docs/zoneddatetime.html
[drop]: https://fullcalendar.io/docs/eventDrop
[timezone]: https://fullcalendar.io/docs/timeZone
[backup]: https://www.sqlite.org/backup.html
[alter]: https://www.sqlite.org/lang_altertable.html
[txn]: https://www.sqlite.org/lang_transaction.html
