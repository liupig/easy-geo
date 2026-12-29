# Easy GEO · Multi-platform publishing

**English** · [简体中文](README.zh-CN.md)

**Easy GEO is an open-source, local-first publishing tool for Generative Engine Optimization (GEO).** Create your content in your favorite editor or AI coding assistant. Then use Easy GEO to review and publish Markdown articles, image posts, videos, and text updates across platforms and track the results for each account.

Drag files into the web app or connect to the same local service through **MCP, an Agent Skill, the CLI, or the REST API**. You can run Easy GEO without a language model or a model API key.

[33 platforms, 14 verified logins](#supported-platforms) · [Quick start](#quick-start) · [Integrations](#integrations) · [User guide (Chinese)](docs/usage.md) · [MIT license](LICENSE)

![Easy GEO's local web app with account selection on the left, a Markdown article in the center, and a preview and preflight checks on the right](docs/workbench.png)

## How Easy GEO fits into a GEO workflow

[Generative Engine Optimization (GEO)](https://arxiv.org/abs/2311.09735) aims to make useful information easier to discover and cite in AI-generated answers. Easy GEO handles **distribution and publication checks**.

Suppose you’ve released a new version of an open-source project. People will ask how to install it and whether their old configuration still works.

1. **Start with a source readers can verify.** Document the version, release date, installation steps, and compatibility details. Link to the original release notes.
2. **Adapt the material for each audience.** Import a Markdown tutorial with local images. Add tags for CSDN, choose a category for Juejin, and give the Zhihu article a title and introduction focused on migration. Publish a separate video walkthrough on Bilibili and YouTube.
3. **Check each destination.** Before submitting, compare project names, version numbers, and source links across drafts. Check for missing fields and duplicate posts. After submission, review each platform’s response and open the resulting links to verify what visitors can see.

A platform can accept a submission before the post is publicly visible. Easy GEO records the status it can verify. Search indexing, rankings, and citations in AI answers are outside its control.

## Supported platforms

As of **December 28, 2026**, Easy GEO integrates with **33 platforms**. We’ve verified sign-in with real accounts on **14** of them. The remaining **19** await verification.

**Checked** means we signed in with a real account. **Unchecked** means sign-in is still unverified. Opening a login page or passing a simulated test doesn’t qualify. A checked box does not guarantee successful publication in every format. Each entry lists the platform ID and available formats.

### Chinese platforms · 11 of 17 logins verified

- [x] **Douyin (抖音)** `douyin` · Videos
- [x] **Bilibili (哔哩哔哩)** `bilibili` · Videos, image posts, text posts
- [x] **Kuaishou (快手)** `kuaishou` · Videos
- [x] **WeChat Channels (微信视频号)** `channels` · Videos
- [x] **Xiaohongshu (RedNote, 小红书)** `xiaohongshu` · Image posts, videos
- [x] **Weibo (微博)** `weibo` · Image posts, text posts
- [x] **Zhihu (知乎)** `zhihu` · Articles
- [x] **Toutiao (今日头条)** `toutiao` · Articles
- [x] **Baijiahao (百家号)** `baijiahao` · Articles, videos
- [x] **CSDN** `csdn` · Articles
- [x] **Juejin (稀土掘金)** `juejin` · Articles
- [ ] **Cnblogs (博客园)** `cnblogs` · Blog posts
- [ ] **Jianshu (简书)** `jianshu` · Articles
- [ ] **WeChat Official Accounts (微信公众号)** `wechat` · Articles, **saved as drafts only**. Publish manually in WeChat.
- [ ] **Sohu (搜狐号)** `sohu` · Articles
- [ ] **NetEase (网易号)** `netease` · Articles
- [ ] **Tencent Penguin (企鹅号)** `penguin` · Articles

### International platforms · 3 of 16 logins verified

The four [technical article integrations](docs/technical-publishing.md) support the main workbench, CLI, MCP, REST API, local scheduling, and receipt checks. They use each platform’s own API.

- [ ] **DEV Community** `devto` · Markdown tutorials with an optional canonical URL
- [x] **GitHub** `github` · New Markdown documents in a selected repository and branch
- [ ] **WordPress** `wordpress` · Posts on self-hosted HTTPS sites
- [ ] **Qiita** `qiita` · Markdown articles with tags

- [x] **YouTube** `youtube` · Videos, Shorts, Community image and text posts
- [x] **X (Twitter)** `x` · Text, images, videos, threads
- [ ] **TikTok** `tiktok` · Videos, photo galleries
- [ ] **Instagram** `instagram` · Images, carousels, Reels, Stories
- [ ] **Facebook** `facebook` · Text, images, videos, group posts
- [ ] **Threads** `threads` · Text, images, videos, threads
- [ ] **LinkedIn** `linkedin` · Text, images, videos, PDF documents
- [ ] **Bluesky** `bluesky` · Text, images, videos, threads
- [ ] **Pinterest** `pinterest` · Images, videos, Pins with destination links
- [ ] **Mastodon** `mastodon` · Text, images, videos, threads
- [ ] **Google Business Profile** `googlebusiness` · Updates, events, offers
- [ ] **Substack Notes** `substack` · Short posts, images, videos

We verified YouTube and X sign-in using [direct connections](docs/overseas-login.md). These use a browser session or the platform’s own authorization flow. Some platforms require you to confirm the final action on their site. The optional [Buffer integration](docs/overseas.md) requires a separate connection and sends your content and media to Buffer. [Available formats](docs/overseas-content.md) vary by connection type.

## Quick start

Easy GEO runs on Windows, macOS, and Linux. Install Node.js 22.15 or later, npm, and Chrome or Edge. Video previews and duration checks also require FFmpeg and FFprobe. See the [local setup guide](docs/desktop.md) for details.

[Download and extract the source ZIP](https://github.com/liupig/easy-geo/archive/refs/heads/main.zip). On Windows, double-click `start.cmd`. On macOS or Linux, run `sh start.sh`. The launcher installs dependencies on first use.

You can also clone the repository and start the service from a terminal.

```sh
git clone https://github.com/liupig/easy-geo.git
cd easy-geo
npm ci
npm start
```

Open the [local web app](http://127.0.0.1:17321/) and try importing an illustrated tutorial. The interface is in Chinese, so the steps below include the labels you’ll see on screen.

1. In **Platform accounts** (平台账号), sign in to each destination and complete any QR code or identity checks.
2. In **Publish** (内容发布), select **Article** (文章). Choose **Import Markdown** (导入 Markdown) → **Select manuscript folder** (选择稿件文件夹). Pick the folder containing your Markdown file and images.
3. Select the accounts to use. In **Platform settings** (分平台设置), adjust titles, tags, categories, and disclosures. Choose **Review final drafts** (核对各平台定稿) to check required fields, images, and possible duplicates.
4. Publish now or schedule the post. Check **Publishing history** (发布记录) for each result. If a result is unclear, check the original account before retrying to avoid duplicates.

**Uploading files and running preflight checks won’t publish anything.** Media stays local by default. The optional [Baidu Netdisk integration](docs/desktop.md#百度网盘素材) lets you back up media or import videos and images from your drive or a shared link before publishing. [Support and verification](http://127.0.0.1:17321/#support) shows account and test results for your installation.

## Integrations

### AI coding assistants

Open **Integrations** (外部工具接入) in the web app. Grant access only to the folder containing your finished work, then copy the generated [MCP configuration](docs/usage.md#mcp) into your client.

If your assistant supports Agent Skills, copy the [easy-geo directory](skills/easy-geo/) into its skills folder. Try this request.

> Use $easy-geo to import the tutorial and images from my exports folder. Run preflight checks for Zhihu, CSDN, and Juejin. List the missing fields for each platform and stop before publishing.

### CLI and REST API

With the local service running, run these commands from the project directory to list article destinations, inspect CSDN’s fields, and check a sample text post.

```sh
npm run geo -- platforms article
npm run geo -- options article csdn
npm run geo -- check examples/post.json
```

The [sample post](examples/post.json) targets Weibo and Bilibili. If either account is disconnected, the check will prompt you to sign in. Scripts can also use the [REST API](docs/usage.md#rest-api). The service listens only on the loopback interface. Keep the port private and never share your local token.

## Documentation

The detailed guides are currently in Simplified Chinese.

- **Publishing** · [Markdown and local images](docs/usage.md#导入带本地图片的-markdown) · [Platform requirements](docs/publish-requirements.md) · [Confirmations and troubleshooting](docs/usage.md#平台确认与常见问题)
- **Managing posts** · [Multiple accounts](docs/modules/accounts.md) · [Scheduling and calendar](docs/modules/calendar.md) · [Media library](docs/modules/library.md) · [Submission results](docs/modules/delivery.md)
- **Integrations and development** · [MCP](docs/usage.md#mcp) · [Agent Skill and CLI](docs/usage.md#skill-与命令行) · [REST API](docs/usage.md#rest-api) · [Architecture](docs/architecture.md) · [Adding a platform](docs/usage.md#如何新增平台)

## License

Easy GEO’s code, documentation, and Agent Skill are available under the [MIT License](LICENSE). Keep the copyright and license notices when redistributing copies. Third-party dependencies, trademarks, and icons remain subject to their respective licenses and terms.

Icons for Chinese platforms come from their public favicons or app icons. International platform icons come from [Simple Icons 13.21.0](https://github.com/simple-icons/simple-icons/tree/13.21.0). They identify platforms in the web app. Easy GEO is independent of the listed platforms.
