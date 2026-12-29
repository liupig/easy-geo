# 海外技术文章发布与验收

在[本机工作台](http://127.0.0.1:17321/)打开「平台账号」，选择「海外 → 技术写作」。四个渠道使用自己的官方接口，连接后可在「内容发布 → 文章」选中，也可添加到账号组、本地排期和批次。无需 Buffer。

## 连接目标

- **[DEV.to](https://developers.forem.com/api/v1)** 在 [DEV 设置](https://dev.to/settings/extensions)生成 API Key。支持 Markdown、最多四个小写字母或数字标签和可选的原文地址。按[社区规范](https://dev.to/guidelines-for-ai-assisted-articles-on-dev/)披露 AI 辅助并核对内容，AI 辅助文章不能用于推广业务、项目或课程。
- **[GitHub](https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents)** 使用本机已登录的 GitHub CLI 或仅授予目标仓库 Contents 读写权限的受限令牌。填写 `owner/repo` 和现有分支，留空时绑定连接当时的默认分支。连接会核对账号、仓库和分支，写入前重新核对。直接提交会在该分支产生一次提交，路径为 `docs/articles/<articleSlug>.md`。文件名仅允许小写英文字母、数字和连字符。只新增，不更新已有文件。需要评审时先选择已建好的评审分支。是否触发站点部署取决于仓库工作流。
- **[WordPress](https://developer.wordpress.org/rest-api/reference/posts/)** 支持自托管 HTTPS 站点，需有公网 IPv4、REST API、发布权限和[应用程序密码](https://developer.wordpress.org/rest-api/using-the-rest-api/authentication/)。填写网站地址、用户名和该应用程序密码。Markdown 转为 HTML，可设置摘要。不会跟随重定向传递授权。
- **[Qiita](https://qiita.com/api/v2/docs)** 在[令牌设置](https://qiita.com/settings/tokens/new)授予 read_qiita、write_qiita 权限，使用 Markdown 和 1 至 5 个不含空白的标签。适合日语技术实践。

四个接口均以公开投稿或写入指定分支为目标。正文图片需事先托管并使用公开 HTTPS 链接。包含未托管的本地图片或 `media:` 占位符时，预检会指出问题。请勿把令牌放入稿件、日志或聊天中。

## 自动化流程

在项目目录执行以下只读命令。示例稿件用于检查字段，无需提前创建发布任务。

```sh
npm run geo -- platforms article tech global
npm run geo -- options article devto
npm run geo -- check examples/technical-article.json
```

命令行连接使用 `connect-article github owner/repo [branch]`、`connect-article devto`、`connect-article wordpress https://blog.example.org username` 或 `connect-article qiita`。GitHub 默认调用本机 gh。也可通过进程环境变量 EASY_GEO_GITHUB_TOKEN、EASY_GEO_DEVTO_KEY、EASY_GEO_WORDPRESS_APP_PASSWORD、EASY_GEO_QIITA_TOKEN 传入对应凭据。首次连接完成后由本机服务加密保管，CLI 和 MCP 提交只引用账号。可在工作台断开连接并在各平台撤销授权。

1. 在工作台的独立稿或 JSON 的 `variants` 中分别设置文案。GitHub 需要 `articleSlug`，DEV.to 可提供 `canonicalUrl`，WordPress 可提供 `summary`。只选择本次要发送的目标。
2. 通过 [MCP](usage.md#mcp) 的 `geo_platforms`、`geo_options`、`geo_check` 检查账号、文案、重复记录和目标。核实 GitHub 分支、文章公开范围和声明。
3. 获得投稿授权后，立即发布调用 `geo_submit` 并复用预检的 requestId，再调用 `geo_status`。通过 [REST](usage.md#rest-api) 或 CLI 操作时复用预检快照及幂等请求编号。需要[排期](modules/calendar.md)时，先执行 `dispatch-preview`，再带原确认值执行 `dispatch`。仅本机执行排期，到时服务须在运行。
4. 平台回执必须能对应作品或文档。收到编号后自动发起一次无凭据的公开读取，核对作品标识及正文。私有仓库、待审核或缓存延迟时可在「发布记录」再次核实。网络中断、身份冲突或结果不明确时先核对原投递，不自动补发。

## 如何复验

`npm run build` 后运行 `node --import tsx --test test/article-api.test.ts test/mcp.test.ts`。测试使用隔离数据库和模拟写入，包括工作台连接、API 预检、MCP 确认、排期、去重、身份变化、回执错配与公开核验。GitHub Actions 的桌面兼容性工作流也运行这些测试。测试不会向真实账号发帖。

真实验收请在[支持与验收](http://127.0.0.1:17321/#support)按「文章 API」筛选。分别记录已连接、已接收和公开可读。公共接口返回成功仅说明该端点可达，测试夹具和预检也不会计入真实投稿。
