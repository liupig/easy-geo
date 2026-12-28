# 海外直连 · 登录、投稿与验收

[12 个平台的内容清单](overseas-content.md) · [各平台接口与授权依据](overseas-direct.md) · [原有 Buffer 路径](overseas.md)

## 从工作台开始

1. 在「平台账号」找到目标平台，点 **登录**。也可以从侧栏「海外直连」选平台和稿件类型后点同一个按钮。无需填写应用 ID、密钥、回调地址、令牌或 Cookie。
2. 在平台自己的网页登录，按官网提示完成扫码、验证码或授权确认。官方授权完成后程序会自动接收回调并核对发布身份。官网会话登录则会在隔离浏览器里复查登录状态。确认成功后显示账号名称。拒绝授权不会连接账号。
3. 经官方授权登录时，会自动获取 YouTube 频道、Facebook 公共主页和 Google 商家门店。只有一个目标时自动绑定。出现多个目标时按名称选择，避免误发。Facebook 群组使用官网会话，独立于公共主页接口权限。
4. 点「直连投稿」，选择类型，填写正文或点「从当前稿件导入」。依页面提示添加本机文件或 HTTPS 素材。点「本机预检」只检查格式、已有账号信息与本机文件。点「添加账号」可在同一平台保留多个身份。用「发布身份」选择账号，每个账号可以分别加入批次，同一连接保留最后加入的快照。切换平台或类型会暂存本次编辑，离开直连页面会清空未提交的直连草稿和批次。
5. 提交单稿或批次前在页内核对账号、内容和素材。直连只做立即投递，原工作台的一键分发与日历仍沿用原通道。官网辅助填稿在后台上传。打开工作台的「待你确认 → 查看并确认」，核对声明、可见范围和其他选项，在画面中完成发布。结束核对后到「发布记录 → 海外直连记录」核实。人工补录链接不算平台验证成功。
6. 主面板的「连接 Buffer」是原有的可选通道。直连账号与 Buffer 账号分别管理。断开连接只清除相应的本机凭据，若需撤销权限请在平台官网操作。

上传和账号核对默认使用无头浏览器。只有主动登录或授权会打开桌面窗口。启用「平台账号 → 仅自动提交」后，官网辅助填稿在上传前停止，X 单稿直接提交、Substack Notes 及官方接口仍然可用。详见[后台任务与页内确认](desktop.md)。

## 工作台自动完成的步骤

- **官方授权**　服务配置了对应应用时，程序打开平台授权页，校验一次性请求，交换令牌，读取账号并加密保存。支持刷新的授权会在检测和投稿时按有效期自动续期。Mastodon 可向所用实例自动注册客户端。X 没有配置开发者应用时可以直接登录官网。
- **X 网页登录**　在 [海外直连 → X](http://127.0.0.1:17321/#direct/x) 点「登录」，在独立 Chrome 或 Edge 完成 X 登录和验证。看到 X 主页后关闭专用窗口，工作台会在后台核对账号菜单与个人资料链接。登录失败可用原窗口继续，或关闭窗口后重新核对。更换账号会停止投稿，断开连接会移除对应的专用资料。不会把登录信息或素材发送给 Buffer。
- **X 官网投稿**　可选文字、1 至 4 张图、单个视频或 2 至 25 段串帖。每两段之间单独写一行 `---`。默认「页内核对 X 稿件」供本人检查和发布。「确认后直接发到 X」仅对确认过的单份稿件提交一次，使用当前账号的可见范围。[X 自动化规则](https://help.x.com/en/rules-and-policies/x-automation)禁止用非 API 的网站脚本操作账号，存在停号风险。本站不把 X 网页投稿加入批次。发布后核对原帖的作者、时间、正文及附件，缺少证据时保留待核实状态。请先检查原帖，避免重复提交。
- **YouTube 网页登录**　没有配置官方授权时，桌面工作台优先启动普通 Chrome，找不到时使用 Edge。请仅在新窗口中登录 Google，打开 YouTube Studio 的频道首页，然后关闭这个专用窗口。工作台会在后台用同一份专用登录资料核对频道。若 Studio 显示浏览器兼容建议，只使用其提供的站内「跳至 YouTube 工作室」入口。没有可用入口时停止，登录或验证仍需本人完成。显示“已登录”和频道名称后连接才算成功。不要在此窗口开启浏览器同步或存放其他账号资料。登录过程由本人操作，程序不控制 Google 登录页。会话保留在本机独立的浏览器资料目录，工作台加密保存目录标识和浏览器类型。检测和辅助填稿时会重新核对频道，断开连接会清除这个专用目录。核对失败后专用资料会保留在本机，重启工作台后也可使用。「重新核对频道」会直接检查原会话，「继续登录」会重新打开同一个专用窗口。放弃本次登录时，可点「清除登录资料」。若仍出现安全提示，请参照 [Google 登录帮助](https://support.google.com/accounts/answer/7675428?hl=zh-Hans) 检查浏览器更新和 JavaScript，或使用由服务方配置的官方授权。
- **其他官网登录**　没有应用配置时，TikTok、Instagram、Facebook、Threads、LinkedIn、Pinterest、Bluesky、Google 商家和 Substack Notes 可以尝试使用独立的 Chrome 或 Edge 窗口。程序通过官网界面确认账号，在新的隔离环境里恢复同一身份，再用当前操作系统对应的[本机凭据保护方式](desktop.md)加密保存。没有读取其他浏览器配置中的登录信息。平台可能限制自动化浏览器登录，例如 [Google 的登录说明](https://support.google.com/accounts/answer/7675428?hl=zh-Hans)。遇到限制时停止，不能保证真实账号一定能登录。
- **投稿方式**　官方接口按下表提交。官网会话不会被用作 API 令牌。新增网页路径以辅助填稿为主，不保证网页支持接口的全部字段和类型。复杂编辑器、活动时间、视频声明、画板及可见范围等要在官网复核。网页模式可以选择本机素材。Substack Notes 通过网页提交并检查新作品，Facebook 群组由本人发布。平台页面调整可能使识别失效。
- **数据边界**　登录不触发发布。账号显示名、发帖结果、编号和素材副本保存在本机。官方授权请求及多目标选择各有 10 分钟有效期。登录或授权过期时请重新登录。

## 服务部署说明

以下操作只面向维护 Easy GEO 的人，普通用户无需操作。

- 环境变量按 `EASY_GEO_<大写平台 ID>_` 加 `CLIENT_ID`、`CLIENT_SECRET`、`REDIRECT_URI`、`SCOPES` 或 `TARGET` 设置。按应用类型配置，避免把私密凭据打包进前端或提交到仓库。默认权限与端点见[官方授权实现](../src/direct/auth.ts)。可选的 `TARGET` 供固定频道、主页、门店或 LinkedIn 组织使用。Mastodon 默认实例为 mastodon.social，可通过 `EASY_GEO_MASTODON_ORIGIN` 指定可信 HTTPS 实例。
- 允许本机返回的平台登记 `http://127.0.0.1:17321/direct/callback/<平台 ID>`。要求 HTTPS 的平台可将 [回调转发服务](../scripts/direct-relay.ts)部署到自己的 HTTPS 站点。运行 `node --import tsx scripts/direct-relay.ts` 后，反向代理只转发 `/direct/callback/<平台 ID>` 至本机 18328 端口，禁用请求参数日志和缓存。把完整的 HTTPS 地址登记在平台并设置为该服务的 `REDIRECT_URI`。此服务使用[固定本机回调目标](../src/direct/relay.ts)，不接受任意跳转地址。平台仍须允许此回调方式。此仓库未部署公网服务，也没有内置第三方应用的凭据。
- 外部平台要求的应用注册、权限审核、配额或付费由服务方处理。使用已有账号或刷新令牌的本机管理接口保持兼容，普通登录不需要操作这些接口。

## 从主发布页投稿到 YouTube

选择「视频」「图文」或「动态」，勾选带有频道名称的 YouTube。普通视频和 Shorts 在「YouTube 视频类型」中切换。只选 YouTube 时点击「后台填稿到 YouTube」。同时选择其他平台时，其余平台继续按各自的发布方式处理。YouTube 网页投稿需在工作台的官网画面中确认，结束核对后未收到平台回执的任务保留为待核实。需要定时发布时，请在官网设置时间。

主发布页调用本机接口时，网页投稿所用的 `youtubeWeb` 来自 `GET /api/direct` 中 YouTube 浏览器连接的 `generation`。更换频道后需要重新勾选。原有 Buffer 视频路径继续使用 Buffer 的参数和账号。

## 各平台接口投稿要求与 Notes 网页流程

| 平台 ID | 本机选项 | 提交前检查 |
| --- | --- | --- |
| youtube | short, video | Shorts 限方形或竖屏且最长 180 秒。普通视频支持横屏和长视频。视频使用 FFprobe 预检，最终分类由 YouTube 决定。官网填稿后需核对受众、可见性和声明。 |
| youtube | post, photo | 社区文字帖与图片帖使用网页频道。支持 1 至 10 张本地 JPG 或 PNG，每张最大 16 MB。图片帖可不写文字。 |
| tiktok | video, gallery | 视频上传需 FFprobe。1～35 张图填入已在应用验证的 HTTPS 来源。直发按账号权限选择隐私和互动项。选择收件箱仅上传素材，由本人补充文案并发布。 |
| instagram | photo, carousel, reel, story | 专业账号使用可访问的 HTTPS 素材。轮播可混合 2～10 张图片或视频。Story 单图或单视频不带独立文案，需商业账号权限。 |
| facebook | post, photo, video, group | 公共主页用官方接口。群组填数字 ID，后台填稿后由本人核实身份、群组并点击发布。 |
| x | post, photo, video, thread | 支持独立浏览器网页登录。使用官方 API 时需要写入权限，媒体需要 media.write，接口可能按用量收费。 |
| threads | post, photo, video, thread | 图像和视频填 HTTPS 地址。创建容器并等到就绪后再提交。测试用户以外的授权取决于应用审核。 |
| linkedin | post, photo, video, document | 个人发帖留空组织 ID。组织发帖需组织数字 ID 与相应权限。独立文档支持 PDF，最大 32 MB，帖子可见性为公开。 |
| pinterest | photo, video, link | 填写画板数字 ID。外链 Pin 要带图或视频和 HTTPS 目标地址。视频另需封面图 HTTPS 地址。 |
| bluesky | post, photo, video, thread | 本机图片或 MP4 视频。按 DID 确认账号，回执保留 AT URI。 |
| mastodon | post, photo, video, thread | 以实例返回的字符限制为准，发送时使用实例的防重请求头。 |
| googlebusiness | update, event, offer | 需要获批的商家 API 项目和 `accounts/数字/locations/数字`。可附一张 HTTPS 图片。活动与优惠按门店当地时间填写起止日期。 |
| substack | note, photo, video | 只发 Notes。使用网页编辑器，识别到新作品链接和匹配正文后确认。无法确认时到本人主页核实。 |

四种串帖都在正文中用独占一行的 `---` 分段，按顺序建立回复关系。当前支持 2～25 段纯文字。平台处理时长和媒体规则可能导致提交后仍需审核。需要远端可读地址时，请自行提供已获授权的素材地址，并确保平台处理期间链接可用。工作台不会自动开放本机文件或向其他图床上传。

[TikTok 直发用途和审核要求](https://developers.tiktok.com/docs/en/content-sharing-guidelines)限制了纯自用上传工具，未审核应用的直发仅限私密。可按实际许可使用[收件箱上传](https://developers.tiktok.com/docs/en/content-posting-api-get-started-upload-content)。[Facebook 群组](https://support.buffer.com/articles/using-facebook-with-buffer-jY1AM9fz2G)保留人工完成步骤。[X 自动化规则](https://help.x.com/en/rules-and-policies/x-automation)要求通过接口操作。Substack 使用[官方 Notes 编辑入口](https://support.substack.com/hc/en-us/articles/14564821756308-Getting-started-on-Substack-Notes)，页面结构变更可能需要调整定位。

## 本机接口与验收

接口使用原有本机鉴权。所有 `:p` 均为上表中的平台 ID。不要给浏览器脚本或日志暴露授权值。

- `GET /api/direct` 读取直连账号、配置可用性和最近回执。接口不返回令牌。
- 工作台调用 `POST /api/direct/:p/login`，只传稿件类型，例如 `{"format":"short"}`。服务端按平台选择官网会话或官方授权。授权回调由 `GET /direct/callback/:p` 接收，多目标时调用 `POST /api/direct/:p/choose` 选择本次授权返回的目标。
- 原有 `authorize`、`callback`、`connect`、`browser` 接口供受信任的本机集成兼容使用。
- `POST /api/direct/:p/verify` 指定 mode 为 api 或 browser。`DELETE /api/direct/:p/:mode` 断开指定通道。
- 常规文件走 `POST /api/media`，PDF 走 `POST /api/direct/document`。稿件结构见[共享类型](../src/direct/catalog.ts)与[服务端校验](../src/direct/validate.ts)。
- `POST /api/direct/:p/check` 请求体是稿件。例如 `{"format":"thread","text":"第一条\n---\n第二条","assets":[]}`。检查不会创建任务或触发远端发布。
- `POST /api/direct/:p/publish` **会触发实际投递**。提交 `{generation,draft}` 并提供唯一的 `Idempotency-Key`。同一请求重放只取回原记录，同一账号代次 24 小时内重复内容会提示核实。
- `GET /api/direct/results/:id` 查询本机记录，`POST /api/direct/results/:id/sync` 查询平台处理状态，`POST /api/direct/results/:id/proof` 补录人工核实的链接。

**本次验证范围**　[自动测试](../test/direct.test.ts)在临时 SQLite、模拟接口与本机 Chrome 上进行。43 个选项覆盖发帖分支、素材传递和回执状态。浏览器站点使用模拟页面，未登录真实账号或向外发帖。真实验收时每个选项分别记录账号授权、上传、提交、平台作品编号、可见范围和核对时间。只有在用户指定账号、内容及发布范围后再执行真实投稿。

在项目根目录运行下列命令可复查本地结果。先构建工作台，再执行直连测试。运行全部项目测试可使用 `npm test`。

```powershell
npm run build
node --import tsx --test test/direct.test.ts test/youtube-login.test.ts test/x-web.test.ts
```

直连用例还覆盖 10 个平台的开发者应用授权请求、回调地址校验、重复提交、换号、串帖中断、重启恢复、TikTok 收件箱状态，以及 Chrome 中的 PDF 附件切换、双平台批量提交与模拟网页编辑器。模拟接口只验证本项目发出的请求和本地处理逻辑。平台是否给当前应用开放相应权限、实际编辑器结构及真实作品是否可见，均留待账号实测。
