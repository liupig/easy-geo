# GitHub 多平台发布工具调研

调研日期 2026-12-26 · 9 个发布项目。产品取舍见 [Easy GEO 产品规划](product-roadmap.md)，发布目标清单见[分发平台调研](content-distribution-platforms.md)。

**最值得 Easy GEO 组合起来的三项能力，是麦田的分平台创作与数据回收、MultiPublish 的后台核对、Wechatsync 的文章图片转存。** 三者分别解决创作者每天会遇到的三个问题。每个平台该怎么写？刚才那条到底发出去了没有？换了编辑器，内容还完整吗？

## 九个项目各自擅长什么

| 项目 | Stars | 最近推送 | 适合谁 | 工作流程和主要限制 |
| --- | ---: | --- | --- | --- |
| [AiToEarn](https://github.com/yikart/AiToEarn) | 31,198 | 12-21 | 要统一管理创作、排期、互动的运营团队 | 有在线服务和 Docker 部署，AI 可生成图文和视频。自建还要处理平台授权、模型和存储配置。 |
| [social-auto-upload](https://github.com/dreammis/social-auto-upload) | 17,840 | 11-27 | 用脚本或 AI 助手发视频的创作者 | 抖音、快手、小红书、B 站、视频号均列出定时能力。主线是 CLI 和 Skill，[旧 Web 界面](https://github.com/dreammis/social-auto-upload/blob/main/docs/legacy-web.md)已退出主线维护。公众号最终发表需管理员扫码。 |
| [Wechatsync](https://github.com/wechatsync/Wechatsync) | 6,805 | 12-19 | 公众号作者、技术博主 | 浏览器扩展复用登录状态，自动转存正文图片，提供 CLI 和 MCP。默认同步到草稿箱，30 多个目标里也有只导出 Markdown 的站点。 |
| [麦田](https://github.com/CzzzzzzJ/mdldm-maitian) | 3,385 | 12-24 | 需要比较同一期视频在各站表现的博主 | [Skill 分站写稿](https://github.com/CzzzzzzJ/mdldm-maitian/blob/main/skills/maitian-publish/SKILL.md)，插件上传，工作台回填链接、采集数据。B 站、抖音、小红书、视频号由本人点最终发布。 |
| [PostBot](https://github.com/gitcoffee-os/postbot) | 1,901 | 12-26 | 需要同时处理文章、动态、视频、音频的作者 | 浏览器扩展，基础同步无需模型密钥。[抖音视频适配器](https://github.com/gitcoffee-os/postbot/blob/main/src/media/publisher/platform/video/douyin.publisher.ts)有自动提交开关。主分支为开发版，各站实际完成步骤需单独核实。 |
| [COSE](https://github.com/doocs/cose) | 785 | 12-26 | 用 doocs/md 写 Markdown 的作者 | 保留公众号渲染样式并保存草稿，检测登录、分组编辑页，也支持 MCP。主要解决文章排版与同步。 |
| [MultiPublish](https://github.com/whut09/MultiPublish) | 57 | 12-03 | Windows 上管理多个视频账号的个人 | 并发上传、抽帧做封面、跳过已成功目标，提交后查后台标题。7 个视频目标中作者标注 5 个已实测、2 个已适配，图文尚未完整实测。 |
| [auto-upload](https://github.com/s840207702/auto-upload) | 17 | 12-18 | 希望在本机网页配置视频封面和排期的人 | 基于 SAU 衍生项目，细分横竖封面、账号预检和定时设置。调试模式仍会向平台上传素材、填写表单，只在最终提交前停下。 |
| [OmniPost Skill](https://github.com/OmniGoAI/omnipost-skill) | 4 | 10-24 | 用 AI 助手管理多个本地账号的人 | 能查询每个平台的必填项，默认存草稿，列出 41 个目标。公开仓库只有 Skill、规则、示例等，桌面端闭源。仓库将自动发布、MCP 和 CLI 自动化列入专业版。 |

数据取自调研当日 GitHub 仓库 API 的 `stargazers_count` 和 `pushed_at`，日期按北京时间显示，年份均为 2026 年。推送可能只改了文档，Star 只反映仓库关注度。功能来自项目文档和部分源码，未逐款登录投稿，无法据此给出发布成功率、市场份额或付费意愿。

## “支持发布”具体到哪一步

比较项目时，把每个目标拆成“平台 × 内容类型 × 动作”。同一个平台的文章、视频和动态可能走完全不同的流程。下列是各工具在特定场景中的完成标准。

| 实际看到的结果 | 代表案例 | Easy GEO 应展示的下一步 |
| --- | --- | --- |
| 本地生成预览 | Easy GEO 的本地检查 | 显示所选账号、缺少的字段和最终操作，说明尚未向平台上传 |
| 编辑器已填好 | 麦田的国内视频流程、auto-upload 调试模式 | 打开已填写页面，由本人核对并点击提交 |
| 平台草稿已保存 | COSE 的公众号同步、Wechatsync 默认流程 | 打开草稿，补齐排版、声明或封面，再由本人发表 |
| 已获得投稿回执 | Easy GEO 的投稿成功提示或成功页 | 标为平台已接收，继续查看审核和可见性 |
| 后台找到作品 | MultiPublish 按标题查找 | 给出候选作品，核对账号、时间与作品 ID，避免误认同名旧作 |
| 获得作品链接和后续数据 | 麦田的作品链接回填与数据采集 | 显示链接、可见范围和最近采样时间。无法验证公开可见时明确标注 |

## 从实际反馈反推验收用例

以下是具体版本或环境中的用户反馈。个案适合转成回归测试，无法代表项目当前的普遍表现。

1. **文件选中了，上传却没有开始。** [SAU #325](https://github.com/dreammis/social-auto-upload/issues/325) 记录抖音上传长时间停在解析阶段。测试时让页面显示本地视频预览，同时让网络上传失败，检查工具是否停止提交并标出失败步骤。
2. **多站窗口都打开了，只有部分站点写入内容。** [PostBot #6](https://github.com/gitcoffee-os/postbot/issues/6) 报告多选后部分页面空白。逐站回读标题、正文和附件状态，允许单独处理缺项，不覆盖其他平台的成功记录。
3. **平台已排期，本地显示失败。** [AiToEarn #624](https://github.com/yikart/AiToEarn/issues/624) 报告选择 18 点、平台显示 8 点，工具同时报错。[#626](https://github.com/yikart/AiToEarn/issues/626) 提出关联视频号作品和本地记录的需求。模拟提交后断线，保留原任务，回查作品和实际预约时间，阻止重复提交。
4. **正文到了，流程图没了。** [Wechatsync #240](https://github.com/wechatsync/Wechatsync/issues/240) 记录从 CSDN 到公众号时 Mermaid 图表丢失，讨论中已有修复方案。用同一篇含图片、代码、表格和流程图的稿件做回归，逐项提示转换结果。
5. **同系列旧视频被误认为新作品。** [MultiPublish 的标题匹配实现](https://github.com/whut09/MultiPublish/blob/main/src/main/publish-verification.ts) 记录了短标题前缀命中旧稿的情况。用同账号两条同标题视频测试，缺少唯一证据时保留待核实状态。

## 哪些能力值得引入

| 用户要完成的事 | 参考项目 | Easy GEO 的取舍 |
| --- | --- | --- |
| 一份素材生成不同站点的版本 | 麦田、OmniPost | 保留共用事实和出处，单独修改每站文案、封面与分类。锁定人工修改，原创、授权和创作声明由本人填写。 |
| 让发布过程可控 | SAU、auto-upload、PostBot | 统一网页、Skill、API 的平台能力清单。明确区分本地预览、真实上传试填、平台存稿和直接投稿。 |
| 知道内容是否已送达 | MultiPublish、麦田 | 保存每站证据，支持后台核对和手动补录作品链接。结果不明时先查原任务。 |
| 技术文章跨站不丢内容 | Wechatsync、COSE | 优先做正文图片转存、代码块保留和不兼容内容提示。逐站检查实际草稿。 |
| 管好多账号和排期 | AiToEarn、OmniPost、MultiPublish | 任务绑定具体账号。区分平台已预约和本机等待执行，账号变化或错过时间时交给用户处理。 |

具体的界面、优先级和验收范围见 [Easy GEO 产品规划](product-roadmap.md)。
