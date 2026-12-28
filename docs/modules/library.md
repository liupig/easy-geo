# 历史草稿与上传文件

“保存草稿”更新当前类型的快捷稿。“另存草稿”新建独立版本。进入“发布记录 → 历史草稿”可按名称和归档情况筛选，比较或恢复旧版。载入同类型的其他稿件前，可以先保存未提交的修改。旧版的选题、来源和锁定字段继续保留在数据库里。

- `GET /api/topics` 和 `POST /api/topics` 查询或创建选题，字段是 `name` 与 `notes`。`GET /api/documents` 列出稿件，`POST /api/documents` 接收 `content`、选题 ID `topic`、名称 `title`、锁定短语数组 `locks` 和资料说明 `source`。
- `GET /api/documents/:id/revisions` 返回版本列表。`POST` 同一路径写入新版本，必须给出当前 `baseRevisionId`。过时的写入返回 409。`POST /api/documents/:id/archive` 提交 `archived` 布尔值。`GET /api/documents/:id/works` 追溯作品。
- `GET /api/revisions/:id` 返回稿件和素材，`POST /api/revisions/:id/preview` 预检对应版本。

## 媒体与适配

`GET /api/assets` 浏览素材，`POST /api/media` 上传，`POST /api/assets/:id/derive` 传入 `width,height,x,y,zoom,seconds` 生成副本。水平与垂直位置取 0 至 1，缩放 1 至 4 倍。视频截帧依赖本机 FFmpeg。`DELETE /api/assets/:id` 遇到快捷稿、历史稿、任务或计划引用会拒绝。百家号视频需要横封面，抖音支持在独立稿中选用横封面，其他站点继续使用其推荐帧或默认策略。

`POST /api/format` 接收 `body`、可选 `platform`。本机图片写作 `![说明](media:素材UUID)`。仅解析真实图片节点，重复源只上传一次。可通过 `POST /api/assets/import` 显式请求 `url` 并置 `confirmDownload=true`。只接受直连公开 HTTPS 的 JPEG、PNG，限定公网 IPv4，拒绝重定向和凭据，限制 20 MB 并重新解码。远程下载会向图片主机发出请求。

掘金、CSDN 采用 Markdown，公众号生成受限富文本并只存草稿。浏览器投递中会尝试通过编辑器粘贴图片，无法确认上传结果或回读不一致时停止。其他文章编辑器以纯文本适配，正文含图会要求另改平台稿。流程图保留源代码并提示手工转换。平台自有编辑器和登录后文件上传仍需实机验证。

[版本接口](../../src/workspace/library.ts) · [图片处理](../../src/workspace/media.ts) · [解析](../../src/workspace/format.ts) · [转存](../../src/workspace/article-media.ts) · [内容库页面](../../web/workspace/Library.tsx) · [素材页面](../../web/workspace/Media.tsx)

## 自动保存与恢复

编辑停顿约 650 毫秒后按当前编辑会话及稿件类型写入恢复记录，切换到后台时也会尝试保存。看到“已自动保存”表示本机服务已确认。强制结束进程可能丢失尚未写入的最后一段，关闭页面仍有未保存提示。

重新打开相同稿件类型后可以恢复或忽略快照。恢复会载入素材和关联版本，保留原快照供核对。再次手动保存、清空或载入其他稿件会清理当前编辑会话的快照。恢复列表中的历史快照需单独忽略。`GET /api/recoveries` 列出摘要，`GET / PUT / DELETE /api/recoveries/:id` 读取、保存或删除记录。忽略旧快照时携带 `updated`，避免删除其他页面已更新的稿件。

“查看版本与作品 → 版本差异对比”可与任意历史版本比较。正文按行标明新增和删除，平台独立稿、媒体、标签和锁定事实单独列出。较长的变更段落整体展示，控制内存开销。

## 已上传文件

按名称、标签、收藏、类型和文件夹筛选。`PATCH /api/assets/:id` 保存 `name`、`folder`、`tags` 和 `favorite`。`GET /api/assets/:id/references` 返回已保存的引用类型。恢复快照也会阻止删除。拖动图片、缩放或选用常用比例，生成 JPEG 副本后再应用，原文件保留。视频先截帧生成图片，再调整取景。
