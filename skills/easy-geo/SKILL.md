---
name: easy-geo
description: 使用 Easy GEO 本机服务查询国内平台登录状态、上传视频或图片、校验文案、提交跨平台发布任务和查看回执。适用于用户要求发布到抖音、小红书、哔哩哔哩、快手、微博、CSDN、掘金、知乎、头条或博客园。仅要求撰稿、预览或检查时不发布。
---

# Easy GEO

使用 Node.js 22.15+ 运行本技能目录下的 `scripts/geo.mjs`。下文命令都接在 `node "<技能目录>/scripts/geo.mjs"` 后。脚本仅访问本机回环地址，自动读取本机令牌。不要输出令牌、会话、密码、手机号或验证码。

1. 执行 `platforms` 查看平台 ID、支持类型和账号状态。服务离线时从已知的 Easy GEO 项目目录运行 `npm start`。对用户指定且未连接的平台，执行 `login 平台ID`，请用户在官方窗口登录。再次执行 `platforms` 确认 connected。用户要求检测登录或对状态有疑问时用 `verify 平台ID`，它会打开创作页验证会话，不填写或发布。遇到风控或二次验证，交由用户完成。
2. 对每个指定素材执行一次 `upload 文件路径`，只把返回的 id 放入 media。将完整 JSON 写入本地 UTF-8 临时文件，避免在项目中提交私有文案。类型 video 需要一个视频，photo 需要 1–9 张图片，article 和 post 不带素材。除 post 外提供 title，除 video 外提供 body。platforms 只列本次明确授权的目标。
3. 执行 `check 文件.json`。这是本地校验，不能证明平台会接受。用户没声明原创时不要设置 original 为 true。CSDN 需要原创声明及标签。B 站视频需要标签和用户确认的 biliDeclaration，可选“内容无需标注”“含AI生成内容”“含虚构演绎内容”“内容含营销信息”“个人观点，仅供参考”。可用 biliCategory 指定“音乐”等分区。不要替用户猜创作声明。掘金需要有效标签及分类。先补齐错误，不要擅自删掉目标或改写原文。

示例输入

```json
{"kind":"video","title":"作品标题","body":"视频简介","tags":["开发日志"],"media":["上传返回的 UUID"],"platforms":["douyin","xiaohongshu"]}
```

4. 仅在用户明确授权对这份内容及这些平台实际发布时，执行 `key` 并保存返回的请求编号，再执行 `submit 文件.json 请求编号`。同一操作发生网络错误时复用完全相同的文件和请求编号。新编号会创建新任务。
5. 执行 `wait 任务ID`。等待结束后仍在处理可继续用 `status 任务ID` 查看。按平台报告 accepted（平台接收，审核结果未知）、failed（未提交）、expired（需登录）、unknown（结果待核实）及其他状态。不要把入队或草稿当成已发布。对于 unknown 先核实原投稿，禁止自动补发。只在用户要求时对 failed 或 expired 项使用 `retry 任务ID 平台ID`。用 `recent` 找回任务编号，`cancel 任务ID` 只取消排队项。
