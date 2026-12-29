# Easy GEO · 多平台内容分发工具

[English](README.md) · **简体中文**

**Easy GEO 是一款面向 GEO（Generative Engine Optimization，生成式引擎优化）的开源本地发布工具。** 你可以在熟悉的编辑器或 AI 编程工具里完成创作，再把 Markdown 文章、图文、视频或文字动态交给 Easy GEO，逐站核对定稿、提交并追踪回执。

可以直接在浏览器里拖入文件，也可以通过 **MCP、Skill、CLI 或 REST API** 调用同一个本机服务。无需配置大模型或模型密钥。

[33 个平台，14 个已验证登录](#平台目录) · [快速开始](#快速开始) · [接入外部工具](#外部工具接入) · [使用指南](docs/usage.md) · [MIT 许可](LICENSE)

![Easy GEO 本机工作台，左侧选择发布账号，中间导入 Markdown 稿件，右侧预览排版并核对发布条件](docs/workbench.png)

## Easy GEO 在 GEO 中做什么？

[生成式引擎优化（GEO）](https://arxiv.org/abs/2311.09735)关注如何让有用的内容更容易在 AI 搜索的回答中被发现和引用。Easy GEO 负责其中的**内容分发和发布核验**。

比如，你的开源项目刚发布新版本，用户可能会问「这个版本怎么安装？旧版配置还能用吗？」你可以这样安排发布。

1. **准备一份可核对的原文。** 在项目文档中写清版本号、发布日期、安装步骤和兼容范围，保留原始发布说明的链接。
2. **按读者和平台选择形式。** 把带本地插图的 Markdown 教程导入 Easy GEO，给 CSDN 设置标签，给掘金选择分类。给知乎读者的文章则可以单独改标题和正文，重点解释迁移问题。录好的演示视频可另发到 B 站和 YouTube。
3. **逐站核对结果。** 发布前对照各版的名称、版本号和来源链接，检查必填项和重复投稿。发布后在「发布记录」查看各站回执和作品链接，确认访客能否读到正确的版本。

平台接收、访客可见、搜索引擎收录和 AI 引用是不同的结果。Easy GEO 会记录能核实的发布状态，不承诺收录、排名或引用。

## 平台目录

截至 **2026 年 12 月 28 日**，项目已接入 **33 个平台**，其中 **14 个已用真实账号验证登录**，另有 **19 个待验证**。

**勾选表示已验证登录，空框表示待验证。** 只打开登录页或通过模拟测试不会打勾。登录验证不代表每种内容都已实发成功。每行列出平台 ID 和已接入的内容类型。

### 国内平台 · 11 / 17 已验证登录

- [x] **抖音** `douyin` · 视频
- [x] **哔哩哔哩（B 站）** `bilibili` · 视频、图文动态、文字动态
- [x] **快手** `kuaishou` · 视频
- [x] **微信视频号** `channels` · 视频
- [x] **小红书** `xiaohongshu` · 图文、视频
- [x] **微博** `weibo` · 图文、文字动态
- [x] **知乎** `zhihu` · 文章
- [x] **今日头条** `toutiao` · 文章
- [x] **百家号** `baijiahao` · 文章、视频
- [x] **CSDN** `csdn` · 文章
- [x] **稀土掘金** `juejin` · 文章
- [ ] **博客园** `cnblogs` · 随笔
- [ ] **简书** `jianshu` · 文章
- [ ] **微信公众号** `wechat` · 文章，**只写入公众号草稿箱，需本人发表**
- [ ] **搜狐号** `sohu` · 文章
- [ ] **网易号** `netease` · 文章
- [ ] **企鹅号** `penguin` · 文章

### 海外平台 · 3 / 16 已验证登录

[海外技术文章](docs/technical-publishing.md)使用平台官方 API，可在工作台、CLI、MCP 和 REST API 预检、投稿、核对回执，也支持本地排期。

- [ ] **DEV.to** `devto` · Markdown 教程，可指定原文地址
- [x] **GitHub** `github` · 在指定仓库和分支新增 Markdown 文档
- [ ] **WordPress** `wordpress` · 自托管 HTTPS 站点文章
- [ ] **Qiita** `qiita` · Markdown 技术文章与标签

- [x] **YouTube** `youtube` · 普通视频、Shorts、社区图片帖和文字帖
- [x] **X（Twitter）** `x` · 文字、图片、视频、串帖
- [ ] **TikTok** `tiktok` · 视频、多图
- [ ] **Instagram** `instagram` · 图片、轮播、Reels、Stories
- [ ] **Facebook** `facebook` · 文字、图片、视频、群组发帖
- [ ] **Threads** `threads` · 文字、图片、视频、串帖
- [ ] **LinkedIn** `linkedin` · 文字、图片、视频、PDF 文档
- [ ] **Bluesky** `bluesky` · 文字、图片、视频、串帖
- [ ] **Pinterest** `pinterest` · 图片、视频、外链 Pin
- [ ] **Mastodon** `mastodon` · 文字、图片、视频、串帖
- [ ] **Google Business Profile** `googlebusiness` · 商家动态、活动、优惠
- [ ] **Substack Notes** `substack` · 短文、图片、视频

YouTube 和 X 的登录验证使用[海外直连](docs/overseas-login.md)。直连支持官网会话或官方授权，部分流程需要本人在官网确认。可选的 [Buffer 通道](docs/overseas.md)需要单独连接，使用时稿件和素材会发送给 Buffer。各通道支持的[内容类型](docs/overseas-content.md)有所不同。

## 快速开始

支持 Windows、macOS 和 Linux。请先安装 Node.js 22.15 或更高版本、npm，以及 Chrome 或 Edge。视频预览和时长检查还需要 FFmpeg 与 FFprobe，详见[本机部署](docs/desktop.md)。

[下载源码 ZIP](https://github.com/liupig/easy-geo/archive/refs/heads/main.zip) 并解压。Windows 双击 `start.cmd`，macOS 或 Linux 运行 `sh start.sh`。首次启动会安装依赖。也可以克隆仓库并在终端启动。

```sh
git clone https://github.com/liupig/easy-geo.git
cd easy-geo
npm ci
npm start
```

启动后，试着在[本机工作台](http://127.0.0.1:17321/)导入一篇带图教程。

1. 在「平台账号」登录目标平台，按官网提示完成扫码或验证。
2. 在「内容发布」选择「文章」，点击「导入 Markdown → 选择稿件文件夹」，选中包含正文和插图的目录。
3. 勾选账号，在「分平台设置」调整标题、标签、分类和声明。点击「核对各平台定稿」，检查必填项、插图和重复记录。
4. 确认后立即发布或排期，在「发布记录」查看结果。回执不明时先核实原作品，避免重复投稿。

**上传和预检不会发帖。** 稿件和素材默认保存在本机。可在[百度网盘](docs/desktop.md#百度网盘素材)中备份素材，或从自己的网盘和分享链接导入视频、图片，确认后再分发到所选平台。工作台的[支持与验收](http://127.0.0.1:17321/#support)显示你这台电脑上的账号和验收记录。

## 外部工具接入

**在 AI 编程工具里使用。** 打开工作台的「外部工具接入」，只授权存放成品的文件夹，把生成的 [MCP 配置](docs/usage.md#mcp)复制到客户端。如果工具支持 Agent Skills，把 [easy-geo 目录](skills/easy-geo/)复制到它的技能目录，就可以这样调用。

> 用 $easy-geo 导入成品目录下的教程和插图，预检知乎、CSDN 和掘金。列出每个平台缺少的字段，先不要发布。

**在脚本里使用。** 本机服务启动后，在项目目录执行以下命令，分别列出文章平台、查询投稿字段、预检一份示例动态。

```sh
npm run geo -- platforms article
npm run geo -- options article csdn
npm run geo -- check examples/post.json
```

[示例动态](examples/post.json)的目标是微博和 B 站。未连接相应账号时，预检会提示登录。自动化脚本也可调用 [REST API](docs/usage.md#rest-api)。服务仅监听本机回环地址，请勿公开端口或分享本机令牌。

## 使用与开发文档

- **发布内容** · [导入 Markdown 和插图](docs/usage.md#导入带本地图片的-markdown) · [各平台投稿参数](docs/publish-requirements.md) · [平台确认与常见问题](docs/usage.md#平台确认与常见问题)
- **管理发布** · [多账号](docs/modules/accounts.md) · [定时与日历](docs/modules/calendar.md) · [素材库](docs/modules/library.md) · [发布回执](docs/modules/delivery.md)
- **接入与扩展** · [MCP](docs/usage.md#mcp) · [Skill 与命令行](docs/usage.md#skill-与命令行) · [REST API](docs/usage.md#rest-api) · [架构设计](docs/architecture.md) · [新增平台](docs/usage.md#如何新增平台)

## 开源许可

Easy GEO 的项目代码、文档和 Skill 采用 [MIT 许可证](LICENSE)。分发副本时请保留版权声明和许可文本。第三方依赖、商标及图标分别遵循各自的许可和使用条款。

国内平台图标取自对应站点公开的 favicon 或应用图标，海外图标来自 [Simple Icons 13.21.0](https://github.com/simple-icons/simple-icons/tree/13.21.0)，仅用于在工作台中识别平台。Easy GEO 与所列平台没有隶属关系。
