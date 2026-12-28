# 内容分发工具一般支持哪些平台？

调研日期 2026-12-26 · 以国内公开内容分发为主，另列海外社媒、独立站、电商和播客。

**发视频先看抖音、快手、微信视频号、小红书和 B 站。发长文先看微信公众号、今日头条、百家号和知乎。** 图片笔记可从小红书、抖音图文和微博起步。技术文章还要看 CSDN、稀土掘金、博客园、思否、开源中国和 51CTO。

对 Easy GEO，建议优先新增 **[微信视频号](https://channels.weixin.qq.com/)、[微信公众号](https://mp.weixin.qq.com/) 和 [百度百家号](https://baijiahao.baidu.com/)**。视频号出现在全部 5 份视频清单中，公众号出现在全部 5 份文章清单中，百家号在两组里各出现 4 次。

> 本文记录扩展前的调研。当前工作台已接入的平台、操作模式和测试范围见 [Easy GEO 使用说明](../README.zh-CN.md#平台目录)。

## 按手里的内容选平台

| 已有素材 | 首选发布目标 | 可以再扩展到 |
| --- | --- | --- |
| 一条竖屏短视频 | 抖音、快手、微信视频号、小红书 | B 站、百家号、今日头条、微博 |
| 一期横屏教程或评测 | B 站、知乎 | 百家号、企鹅号、西瓜视频、YouTube |
| 一组图片加短文案 | 小红书、抖音图文、快手图文、微博 | 视频号图文、B 站带图动态、微头条 |
| 一篇资讯、观点或品牌长文 | 微信公众号、知乎、今日头条、百家号 | 搜狐号、网易号、企鹅号、大鱼号、简书 |
| 一篇含代码的技术教程 | CSDN、稀土掘金、博客园、思否、开源中国、51CTO | 腾讯云开发者社区、阿里云开发者社区、InfoQ、独立博客 |
| 一段短讯或更新日志 | 微博、B 站动态、微头条 | 海外可选 X、Threads、Bluesky |

**“图文”要看具体入口。** [96 智推][96]和 [SAU][sau]都将抖音、快手、小红书列为独立图文发布目标。公众号编辑器里的图文常指正文穿插图片的长文章。[头条发布工具][toutiao]也将头条文章与微头条分开处理。

## 哪些平台在同类工具里最常见？

选取有公开平台清单的 9 款工具，视频和文章各比较 5 款，96 智推同时进入两组。下表节选国内常见目标，点击表头可打开原始清单。**✓** 表示清单明确列出该用途，**—** 表示该页未列出。每行的次数适用于行内每个平台。头条号与今日头条合并计算，微信公众号和微信视频号分开计算。

统计包含填入编辑器、保存草稿和提交发布，排除只管账号、只看数据、仅导出文件和标注为计划中的功能。次数反映样本里有多常见，不能推断市场份额、发布成功率或流量。文章样本里有多款面向开发者的工具，技术社区的出现频率会偏高。

### 视频分发

| 发布目标 | 出现次数 | [96 智推][96] | [智策矩阵][zc] | [云梭发布][ys] | [SAU][sau] | [MultiPublish][multi] | Easy GEO 视频 |
| --- | ---: | :---: | :---: | :---: | :---: | :---: | --- |
| 抖音、快手、小红书 | 5/5 | ✓ | ✓ | ✓ | ✓ | ✓ | 已接入 |
| 微信视频号 | 5/5 | ✓ | ✓ | ✓ | ✓ | ✓ | 未接入 |
| 哔哩哔哩（B 站） | 4/5 | ✓ | ✓ | — | ✓ | ✓ | 已接入 |
| 百度百家号 | 4/5 | ✓ | ✓ | ✓ | ✓ | — | 未接入 |
| 今日头条 | 3/5 | ✓ | — | ✓ | — | ✓ | 仅有文章 |
| 腾讯内容开放平台（企鹅号） | 3/5 | ✓ | — | ✓ | — | ✓ | 未接入 |
| 微博、知乎 | 3/5 | ✓ | — | ✓ | ✓ | — | 已有站点，未接视频 |
| 大鱼号 | 2/5 | — | — | ✓ | ✓ | — | 未接入 |

其他视频目标可按受众选取。[96 智推][96]还列出微视、AcFun 和拼多多，[social-auto-upload（SAU）][sau]列出支付宝生活号和虎扑。[西瓜视频发布文档][xigua]也提供了单独的投稿入口说明。

### 文章同步

| 发布目标 | 出现次数 | [96 智推][96] | [OpenWrite][ow] | [文章同步助手][wcs] | [COSE][cose] | [SyncCaster][sc] | Easy GEO 文章 |
| --- | ---: | :---: | :---: | :---: | :---: | :---: | --- |
| 微信公众号 | 5/5 | ✓ | ✓ | ✓ | ✓ | ✓ | 未接入 |
| 知乎、今日头条 | 5/5 | ✓ | ✓ | ✓ | ✓ | ✓ | 已接入 |
| CSDN、稀土掘金、博客园 | 5/5 | ✓ | ✓ | ✓ | ✓ | ✓ | 已接入 |
| 百家号、[简书](https://www.jianshu.com/) | 4/5 | ✓ | — | ✓ | ✓ | ✓ | 未接入 |
| B 站文章或专栏 | 4/5 | ✓ | — | ✓ | ✓ | ✓ | 已有视频和动态 |
| [思否](https://segmentfault.com/)、[开源中国](https://www.oschina.net/)、[51CTO](https://blog.51cto.com/) | 4/5 | — | ✓ | ✓ | ✓ | ✓ | 未接入 |
| [网易号](https://mp.163.com/)、阿里云开发者社区 | 3/5 | — | — | ✓ | ✓ | ✓ | 未接入 |
| 腾讯云开发者社区、InfoQ | 3/5 | — | ✓ | — | ✓ | ✓ | 未接入 |
| 微博文章 | 3/5 | ✓ | — | ✓ | ✓ | — | 已有图文和动态 |
| [搜狐号](https://mp.sohu.com/)、少数派、豆瓣、雪球、WordPress | 2/5 | — | — | ✓ | ✓ | — | 未接入 |

如果侧重媒体发稿，可以再看 [企鹅号](https://om.qq.com/)、[大鱼号](https://mp.dayu.com/) 和一点号。[135 编辑器][135]重点展示公众号、百家号、头条号、搜狐号和知乎。这类编辑器的目标用户与技术写作工具不同，选站时应优先看自己的内容类型。

## 海外和垂直渠道

当前项目新增了 12 个海外渠道。实际支持的格式、账号前提和回执语义见[海外分发说明](overseas.md)。

[Buffer 的发布支持表][buffer]与 [Metricool 的分平台发布说明][metricool]共同列出下表前四行的 10 个海外渠道。两款工具对账号类型和内容格式的支持有差异。

| 用途 | 平台 | 选用时注意 |
| --- | --- | --- |
| 海外视频和图片 | TikTok、YouTube、Instagram | YouTube 要区分 Shorts 和长视频。Buffer 列出 Shorts，Metricool 同时列出长视频。 |
| 社交动态 | Facebook、X（原 Twitter）、Threads、Bluesky | Facebook 主页与群组分开看。Buffer 的群组发布需要收到通知后手动完成。 |
| 职业及企业内容 | LinkedIn | 个人资料和组织主页分开授权。 |
| 图片收藏和本地商家 | Pinterest、Google Business Profile | 前者适合图片或视频 Pin，后者适合门店更新。 |
| 海外文章与自建站 | Medium、DEV.to、Substack、WordPress、Typecho | [COSE][cose]列出前两项，[Buffer][buffer]列出 Substack，[文章同步助手][wcs]列出后两项。Hexo 和 Hugo 在该助手中只导出 Markdown。 |
| 电商、汽车及消费 | 淘宝光合、京东、拼多多、得物、车家号、懂车号、什么值得买 | [蚁小二的分类清单][yxe]和[文章同步助手][wcs]可作候选目录，接入前核对商家或创作者身份及商品关联权限。 |
| 播客与音频 | 喜马拉雅、小宇宙、Spotify、Apple Podcasts | [蚁小二][yxe]列有国内音频渠道。[Spotify][spotify]托管的节目要另向 [Apple Podcasts][apple] 等目录提交 RSS，后续可通过订阅源更新。 |

## Easy GEO 接入建议

以仓库版本 `531a5bb` 为准，[平台定义](../src/shared.ts)和[适配器注册表](../src/platforms/index.ts)共列出 **10 个站点**。按类型计算，视频 4 个，图文 3 个（小红书、微博、B 站），文章 5 个，纯文字动态 2 个（微博、B 站）。同一个站点可以有多种用途。按[项目验证记录](../README.zh-CN.md)，4 个视频站点完成过真实账号上传测试，最终投稿和审核结果仍待验收。

1. **先补微信和百度。** 给微信视频号接入视频投稿，给公众号接入文章草稿，给百家号接入文章和视频。只看上表中至少 4 款工具列出的目标，视频覆盖可从 4/6 提至 6/6，文章覆盖可从 5/12 提至 7/12（含草稿同步）。
2. **已有账号优先补格式。** 常做图片笔记就先补抖音、快手图文。常做视频就补头条、微博和知乎视频。常做教程就补 B 站文章，避免把长文发成动态。
3. **按受众扩展。** 媒体团队可先接搜狐号、网易号、企鹅号。开发者团队可先接思否、开源中国、51CTO。已有独立站可优先对接 [WordPress REST API][wp]，分别处理草稿、定时和公开发布。

### 判断一个平台到底能发到哪一步

| 用户能看到的结果 | 可核实的例子 |
| --- | --- |
| 已填入编辑器，等用户确认 | [OpenWrite][ow]要求在目标编辑器确认。部分工具还需手机接力，例如[超级编导的门店扫码流程][super]要求手动选择视频发到视频号。 |
| 已保存草稿 | [微信草稿管理][draft]和[发布能力][publish]是两套接口。微信说明自 2025 年 7 月起收回个人主体、未认证企业主体及不支持认证账号的相关发布接口权限。应先核对账号权限。 |
| 平台已接收，等待审核 | [抖音图片发布接口][dy]需要申请权限和用户授权，审核期间仅自己可见。[头条视频接入方案][tt]只适用于小视频，文章和微头条要另行适配。 |
| 已发布，仍需确认可见范围 | [TikTok 直发文档][tiktok]说明，应用通过审核前，直发内容仅本人可见。验收公开发布时还要检查作品链接和可见范围。 |

本次只查阅公开资料并核对仓库代码，未登录账号或执行投稿。工具版本、平台政策和账号权限都可能改变可用范围。

[96]: https://push.96.cn/
[zc]: https://matrix.zctd.tech/features/multi-platform-publish/
[ys]: https://www.yunsuofabu.com/platform.html
[sau]: https://github.com/dreammis/social-auto-upload/blob/ea113097bd14956975129f0008ecccd221d02218/README.md
[multi]: https://github.com/whut09/MultiPublish/blob/226d488eff69d6d4ae9cbc86c1b22e9ca5aa43ea/README.md
[ow]: https://openwrite.cn/
[wcs]: https://github.com/wechatsync/Wechatsync/blob/f6ff0b05675a532f5e9b6dbb24d29cb6d7d19e3b/README.md
[cose]: https://github.com/doocs/cose/blob/537288e43f680e1be931fdb6b95f146ca1221a85/README.md
[sc]: https://github.com/RyanYipeng/SyncCaster/blob/7ba05f4870b9ae25d55ca8acdf1bfeba08045802/README.md
[135]: https://www.135editor.com/ai_editor/client/home/
[yxe]: https://xueyuan.yixiaoer.cn/article/47566
[toutiao]: https://github.com/niumaniu2586/toutiao-publisher/blob/main/SKILL.md
[xigua]: https://open.douyin.com/platform/resource/docs/openapi/video-management/xigua/create-video/publish-video
[buffer]: https://support.buffer.com/en-us/articles/supported-channels-LM3P7Y4zsp
[metricool]: https://help.metricool.com/scheduling-and-posting-options-by-social-network-cwmb3
[spotify]: https://support.spotify.com/us/creators/article/distributing-your-show-to-other-platforms/
[apple]: https://podcasters.apple.com/support/897-submit-a-show
[wp]: https://developer.wordpress.org/rest-api/reference/posts/
[super]: https://help.superdir.cn/docs/ju-zhen-fen-fa-he-zi-dong-fa-bu-cha-jian-chang-jian-QA
[draft]: https://developers.weixin.qq.com/doc/subscription/guide/product/draft.html
[publish]: https://developers.weixin.qq.com/doc/subscription/guide/product/publish.html
[dy]: https://open.douyin.com/platform/resource/docs/openapi/video-management/douyin/publish-img/publish
[tt]: https://open.douyin.com/platform/resource/docs/ability/content-management/toutiao-publish-solution/
[tiktok]: https://developers.tiktok.com/docs/en/content-posting-api-get-started
