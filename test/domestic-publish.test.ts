import { after, before, test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import type { Browser } from 'playwright-core'
import { launch, publishPage, submissionState } from '../src/browser.ts'
import { blank, issues, resolved, toutiaoTitleLength, type Draft } from '../src/shared.ts'
import { write } from '../src/platforms/tools.ts'
import { browserAdapter } from '../src/platforms/index.ts'
import { waitChannelsVideo } from '../src/platforms/channels.ts'
import { channelsTitleIssue } from '../src/platforms/channelsTitle.ts'
import {
  channelEntries,
  channelsList,
  channelsWorkId,
  newChannelVideo,
} from '../src/platforms/channelsEvidence.ts'
import { waitWeiboPhotos } from '../src/platforms/weibo.ts'
import { articleLists, newArticle } from '../src/platforms/articleEvidence.ts'
import type { WorkLink } from '../src/workspace/contracts.ts'

let b: Browser
before(async () => {
  b = await launch()
})
after(async () => {
  await b.close()
})
const picture = resolve('web/icons/zhihu.png')
const title = '上传完成为什么不等于发布成功'
const body = '上传完成时，服务器还可能在处理视频。核对作品管理，避免重复投稿。'
async function editor(
  t: TestContext,
  site: 'douyin' | 'channels' | 'weibo' | 'zhihu' | 'toutiao' | 'csdn' | 'baijiahao',
  html: string,
  list?: () => string,
) {
  const ctx = await b.newContext({ serviceWorkers: 'block' })
  t.after(() => ctx.close())
  const url = browserAdapter(site).url
  await ctx.route('**/*', (r) => {
    const u = r.request().url()
    const page = (content: string) =>
      r.fulfill({ contentType: 'text/html; charset=utf-8', body: content })
    if (u === url) return page(html)
    if (list && (site === 'zhihu' || site === 'toutiao') && u === articleLists[site]) return page(list())
    if (u.startsWith('https://img.example/'))
      return r.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="90"><rect width="100%" height="100%"/></svg>',
      })
    return r.abort()
  })
  const p = await ctx.newPage()
  await p.goto(url)
  return p
}

test('CSDN starts in a blank editor and retains the previous local document on session refresh', () => {
  const saved = {
    origin: 'https://editor.csdn.net',
    localStorage: [{ name: 'document', value: 'previous draft' }],
  }
  const other = { origin: 'https://mp.csdn.net', localStorage: [] }
  const original = { cookies: [], origins: [saved, other] }
  const clean = submissionState('csdn', original)
  assert.deepEqual(clean.origins, [other])
  assert.equal(submissionState('zhihu', original), original)
  const updated = { ...saved, localStorage: [{ name: 'document', value: 'test article' }] }
  const refresh = submissionState('csdn', { ...clean, origins: [other, updated] }, original)
  assert.deepEqual(refresh.origins, [other, saved])
  assert.deepEqual(original.origins, [saved, other])
})

test('CSDN handles the collapsed title, preserves nonempty articles and stops without an originality declaration', async (t) => {
  const p = await editor(
    t,
    'csdn',
    '<div class="article-bar__title-display" onclick="this.hidden=true;this.nextElementSibling.hidden=false">【无标题】</div>' +
      '<input class="article-bar__title--input" value="【无标题】" hidden>' +
      '<pre contenteditable="true" class="editor__inner">欢迎使用Markdown编辑器\n这里是用户修改的正文</pre>' +
      '<button onclick="this.nextElementSibling.hidden=false">发布文章</button>' +
      '<div class="modal modal__publish-article" hidden><label>文章标签</label><div class="mark_selection_title_el_tag">已选 1 <span>数据库</span></div>' +
      '<input placeholder="键入可添加自定义标签"><div class="tag-list"><span>数据库</span></div>' +
      '<textarea placeholder="默认提取正文前256个字"></textarea><button onclick="document.body.dataset.sent=1">发布文章</button></div>',
  )
  const adapter = browserAdapter('csdn')
  const d = {
    ...blank('article'),
    original: false,
    title,
    body,
    tags: ['数据库'],
    summary: '消息队列和幂等性',
  }
  const prepare = () => adapter.prepare(p, d, [], () => {})
  await assert.rejects(prepare(), /编辑器已有内容/)
  assert.match(await p.locator('pre').innerText(), /用户修改/)
  await p.locator('pre').fill('')
  await assert.rejects(prepare(), /尚未确认本人原创/)
  assert.equal(await p.locator('textarea').inputValue(), d.summary)
  assert.equal(await p.locator('.article-bar__title--input').inputValue(), d.title)
  assert.equal(await p.locator('body').getAttribute('data-sent'), null)
})

test('Weibo waits for every uploaded tile, ignores unrelated feed photos and local previews', async (t) => {
  const p = await editor(
    t,
    'weibo',
    '<article><div class="_picbed_x"><img src="https://img.example/feed"></div></article>' +
      '<textarea placeholder="有什么新鲜事"></textarea><div class="picture"><img src="https://img.example/icon"></div>' +
      '<input type="file" accept="image/png" multiple><div id="box"></div><button>发送</button><output></output>' +
      '<script>document.querySelector("input").onchange=()=>{for(let i=0;i<2;i++){const tile=document.createElement("div");tile.className="_picbed_current";const img=new Image();img.src=URL.createObjectURL(document.querySelector("input").files[i]);tile.append(img);document.querySelector("#box").append(tile);setTimeout(()=>img.src="https://img.example/pic"+i,100+i*1100)}};document.querySelector("button").onclick=()=>document.querySelector("output").innerText="发送成功"</script>',
  )
  let committed = 0
  await publishPage(
    p,
    'weibo',
    { ...blank('photo'), title, body },
    [picture, picture],
    () => committed++,
  )
  assert.equal(committed, 1)
  assert.equal(await p.locator('#box img[src^="https:"]').count(), 2)
  await p.setContent(
    '<div class="_picbed_x"><img src="https://img.example/one"></div><div>素材正在上传中，请稍后</div>',
  )
  await assert.rejects(waitWeiboPhotos(p, 1, 850), /未确认全部图片/)
  await p.setContent('<div>图片上传失败</div>')
  await assert.rejects(waitWeiboPhotos(p, 1, 700), /上传失败/)
})

function channelRow(now: number) {
  return {
    objectId: 'work/ab-c_123',
    createTime: Math.floor(now / 1000),
    status: 1,
    desc: { mediaType: 4, media: [{}], shortTitle: [{ shortTitle: title }], description: body },
  }
}
test('Channels accepts only a unique new video with matching title, description, time and status', () => {
  const now = Date.now()
  const row = channelRow(now)
  const draft = { ...blank('video'), title, body }
  const match = (rows: (typeof row)[]) => newChannelVideo([], rows, draft, now, now + 40000)
  assert.equal(channelEntries({ errCode: 1, data: { list: [row] } }), undefined)
  assert.equal(channelEntries({ errCode: 0, data: {} }), undefined)
  assert.deepEqual(channelEntries({ errCode: 0, data: { totalCount: 0 } }), [])
  assert.ok(channelsWorkId.safeParse(row.objectId).success)
  assert.ok(!channelsWorkId.safeParse('../abc').success)
  assert.ok(!channelsWorkId.safeParse('work/a/b').success)
  assert.deepEqual(match([row]), { workId: row.objectId })
  assert.equal(newChannelVideo([row], [row], draft, now), undefined)
  assert.equal(match([row, { ...row, objectId: 'another' }]), undefined)
  assert.equal(match([{ ...row, status: 0 }]), undefined)
  assert.equal(match([{ ...row, createTime: row.createTime - 60 }]), undefined)
  assert.equal(match([{ ...row, desc: { ...row.desc, description: '另一份文案' } }]), undefined)
  assert.equal(
    match([{ ...row, desc: { ...row.desc, shortTitle: [{ shortTitle: '不同标题' }] } }]),
    undefined,
  )
})
test('Channels recovers a missed receipt from the official list without a second click', async (t) => {
  const p = await editor(
    t,
    'channels',
    '<input type=file accept="video/mp4"><div class="cover-preview-wrap"><img class="cover-img-vertical" hidden></div><input placeholder="填写短标题"><div class="input-editor" contenteditable></div><button>发表</button><div role="alert"></div>' +
      '<script>document.querySelector("input").onchange=()=>{const img=document.querySelector("img");img.src="https://img.example/cover";img.hidden=false};document.querySelector("button").onclick=()=>{document.body.dataset.submitted=(Number(document.body.dataset.submitted||0)+1).toString();document.querySelector("[role=alert]").innerText="请稍后核对"}</script>',
  )
  let reads = 0,
    clicks = 0
  const links: WorkLink[] = []
  const api = 'https://channels.weixin.qq.com/micro/content/cgi-bin/mmfinderassistant-bin/post/post_list'
  await p
    .context()
    .route(channelsList, (r) =>
      r.fulfill({ contentType: 'text/html', body: '<script>fetch("' + api + '")</script>' }),
    )
  await p.context().route(api, (r) => {
    const list = reads++ ? [channelRow(Date.now())] : []
    return r.fulfill({ json: { errCode: 0, data: { list, totalCount: list.length } } })
  })
  await publishPage(
    p,
    'channels',
    { ...blank('video'), title, body },
    [picture],
    () => clicks++,
    undefined,
    (link) => links.push(link),
  )
  assert.equal(clicks, 1)
  assert.equal(await p.locator('body').getAttribute('data-submitted'), '1')
  assert.deepEqual(links, [{ workId: 'work/ab-c_123' }])
})

test('Channels handles duplicate entry buttons, remote cover and an editor from another document', async (t) => {
  const p = await editor(
    t,
    'channels',
    '<button id="first">发表视频</button><button onclick="document.body.replaceChildren()">发表视频</button><iframe hidden srcdoc=" "></iframe><output></output>' +
      '<script>document.querySelector("#first").onclick=()=>{const doc=document.querySelector("iframe").contentDocument;const root=doc.createElement("section");document.body.append(root);root.innerHTML=\'<input type=file accept="video/mp4"><div class="media-progress">100%</div><div class="cover-preview-wrap"><img class="cover-img-vertical"></div><input placeholder="填写短标题"><div class="input-editor" contenteditable></div><button disabled>发表</button>\';const send=root.querySelector("button");root.querySelector("input").onchange=()=>{root.querySelector("img").src="https://img.example/cover";setTimeout(()=>{root.querySelector(".media-progress").remove();send.disabled=false},500)};send.onclick=()=>{document.querySelector("output").textContent="发表成功"}}</script>',
  )
  let count = 0
  await publishPage(p, 'channels', { ...blank('video'), title, body }, [picture], () => count++)
  assert.equal(count, 1)
  assert.equal(await p.locator('input[placeholder]').inputValue(), title)
  assert.equal(await p.locator('.input-editor').textContent(), body)
  await p.setContent(
    '<div class="cover-preview-wrap"><img class="cover-img-vertical" src="https://img.example/cover"></div><div class="upload-progress">100%</div><button>发表</button>',
  )
  await assert.rejects(waitChannelsVideo(p, 650), /上传超时.*100%.*未发表/)
})

test('Channels rejects invalid short titles before attaching a video, including old snapshots', async (t) => {
  for (const title of ['湖面倒映 夕阳余晖', '《温度》：27℃？', '“上传”+10%', '标题"英文":ABC?'])
    assert.equal(channelsTitleIssue(title), undefined)
  for (const mark of ['·', '，', ',', '。', '!', '！', '-', '💻'])
    assert.ok(channelsTitleIssue('上传完成' + mark + '发布了吗')?.includes(mark))
  const p = await editor(t, 'channels', '<input type=file accept="video/mp4">')
  const draft = { ...blank('video'), title: '上传完成 · 发表了吗' }
  await assert.rejects(
    browserAdapter('channels').prepare(p, draft, [picture], () => assert.fail()),
    /短标题不支持「·」/,
  )
  assert.equal(await p.locator('input').evaluate((input: HTMLInputElement) => input.files?.length), 0)
  assert.equal(draft.title, '上传完成 · 发表了吗')
})

test('Channels recognizes a horizontal cover only after upload finishes and the button is enabled', async (t) => {
  const p = await editor(
    t,
    'channels',
    '<div class="cover-preview-wrap"><img class="vertical-img-size cover-img-horizontal" src="https://img.example/landscape"></div>' +
      '<div class="media-progress"><span class="ant-progress-text">0%</span></div><button>发表</button>',
  )
  await assert.rejects(waitChannelsVideo(p, 500), /上传超时.*0%/)
  await p.evaluate(() => {
    document.querySelector('.media-progress')!.remove()
    document.querySelector('button')!.disabled = true
  })
  await assert.rejects(waitChannelsVideo(p, 500), /未确认上传完成/)
  await p.evaluate(() => {
    document.querySelector('button')!.disabled = false
    document.querySelector('img')!.className = 'vertical-img-size cover-img-horizontal-center'
  })
  await waitChannelsVideo(p, 1200)
  await p.evaluate(() => (document.querySelector('img')!.className = 'horizon-img-size'))
  await assert.rejects(waitChannelsVideo(p, 500), /未确认上传完成/)
  await p.evaluate(() => (document.querySelector('img')!.className = 'cover-img-horizontal'))
  await waitChannelsVideo(p, 1200)
})

test('Douyin picks the horizontal slot by its label and the custom picker instead of the AI picker', async (t) => {
  const p = await editor(
    t,
    'douyin',
    '<input type=file accept="video/*"><span>上传成功</span><input placeholder="填写标题"><div class="zone-container" contenteditable="true"></div>' +
      '<div class="coverControl-a">竖封面3:4<button onclick="document.body.replaceChildren()">选择封面</button></div>' +
      '<div class="coverControl-b">横封面4:3<button onclick="document.querySelector(\'[role=dialog]\').hidden=false">选择封面</button></div>' +
      '<div role="dialog" hidden><div>设置横封面</div><i>横封面预览</i><input id="ai" type=file accept="image/png">' +
      '<div><span class="upload-tips-a">上传封面</span><div><input id="local" type=file accept="image/png"><input class="hidden-input-replace" type=file accept="image/png"></div></div>' +
      '<button id="next">设置竖封面</button><button id="done">完成</button></div><button id="publish">发布</button><output></output>' +
      '<script>document.querySelector("#local").onchange=()=>{const bg=document.createElement("div");bg.className="bg-example";bg.style.backgroundImage="url(data:image/png;base64,AA==)";document.querySelector(".upload-tips-a").after(bg)};document.querySelector("#next").onclick=()=>document.querySelector("i").innerText="竖封面预览";document.querySelector("#done").onclick=()=>{document.querySelector("[role=dialog]").hidden=true;document.querySelectorAll(".coverControl-a button,.coverControl-b button").forEach(e=>e.remove());document.querySelector(".coverControl-b").appendChild(new Image()).src="https://img.example/cover"};document.querySelector("#publish").onclick=()=>document.querySelector("output").innerText="发布成功"</script>',
  )
  let count = 0
  await publishPage(
    p,
    'douyin',
    { ...blank('video'), title, body, cover: 'asset' },
    [picture, picture],
    () => count++,
  )
  assert.equal(count, 1)
  assert.equal(await p.locator('#ai').evaluate((e: HTMLInputElement) => e.files?.length), 0)
  assert.equal(await p.locator('#local').evaluate((e: HTMLInputElement) => e.files?.length), 1)
})

const zhCard = (id: string) =>
  '<div class="CreationManage-CreationCard"><a href="https://zhuanlan.zhihu.com/p/' +
  id +
  '"><div class="CreationCardTitle-wrapper"><span>' +
  title +
  '</span></div><div>发布于 刚刚</div></a></div>'
const nowText = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(5, 16).replace('T', ' ')
test('Zhihu direct publish without a dialog captures a new work ID and clicks only once', async (t) => {
  let calls = 0
  const p = await editor(
    t,
    'zhihu',
    '<input placeholder="输入标题"><div class="public-DraftEditor-content" contenteditable=true></div><button onclick="this.dataset.n=Number(this.dataset.n||0)+1;document.querySelector(\'output\').innerText=\'发布成功\'">发布</button><output></output>',
    () => (++calls === 1 ? zhCard('100') : zhCard('200') + zhCard('100')),
  )
  const proof: WorkLink[] = []
  let commits = 0
  await publishPage(
    p,
    'zhihu',
    { ...blank('article'), title, body },
    [],
    () => commits++,
    undefined,
    (v) => proof.push(v),
  )
  assert.equal(commits, 1)
  assert.equal(await p.locator('button').getAttribute('data-n'), '1')
  assert.deepEqual(proof, [{ workId: '200', url: 'https://zhuanlan.zhihu.com/p/200' }])
})
test('Toutiao checks the resolved title with the same units as the editor', () => {
  const d: Draft = { ...blank('article'), title: '项目'.repeat(15) + 'AI', body, platforms: ['toutiao'] }
  const account = { id: 'toutiao' as const, state: 'connected' as const, message: '', updated: 0 }
  assert.equal(toutiaoTitleLength('项目A B'), 3)
  assert.equal(toutiaoTitleLength('项目A、B'), 4)
  assert.equal(toutiaoTitleLength('ABC'), 2)
  assert.match(issues(d, [account], []).join(), /31 字/)
  d.variants = { toutiao: { title: 'AI' } }
  assert.match(issues(d, [account], []).join(), /1 字/)
  d.variants.toutiao!.title = '中'.repeat(28) + 'A B C'
  assert.deepEqual(issues(d, [account], []), [])
  d.variants.toutiao!.articleAi = '采用AI生成内容'
  assert.match(issues(d, [account], []).join(), /声明无效/)
})

test('Toutiao clears late exclusivity defaults and keeps the requested AI disclosure', async (t) => {
  const p = await editor(
    t,
    'toutiao',
    '<input placeholder="标题"><div class="ProseMirror" contenteditable=true oninput="setTimeout(()=>document.querySelector(\'#first\').checked=true,500)"></div>' +
      '<label><input type=checkbox id=first>头条首发</label><label><input type=checkbox id=ai>引用AI</label>' +
      '<button>预览并发布</button><button>确认发布</button>',
  )
  const d: Draft = {
    ...blank('article'),
    title,
    body,
    platforms: ['toutiao'],
    variants: { toutiao: { articleAi: '引用AI' } },
  }
  const a = browserAdapter('toutiao')
  await assert.rejects(
    a.prepare(p, { ...d, title: '中'.repeat(31) }, [], () => {}),
    /31 字/,
  )
  assert.equal(await p.locator('.ProseMirror').innerText(), '')
  await a.prepare(p, resolved(d, 'toutiao'), [], () => {})
  assert.equal(await p.locator('#first').isChecked(), false)
  assert.equal(await p.locator('#ai').isChecked(), true)
})

test('Baijiahao accepts a single terminal caret marker only in the UEditor body', async (t) => {
  const p = await editor(t, 'baijiahao', '<div contenteditable=true></div>')
  const append = (suffix: string) =>
    p.locator('div').evaluate((el, s) => {
      el.addEventListener(
        'input',
        () => {
          el.textContent += s
        },
        { once: true },
      )
    }, suffix)
  await append('\u200d')
  await write(p, 'div', '项目👩‍💻', true)
  await append('\u200d')
  await assert.rejects(write(p, 'div', body), /未完整写入/)
  await append('\u200d\u200d')
  await assert.rejects(write(p, 'div', body, true), /未完整写入/)
  await p.locator('div').evaluate((el) =>
    el.addEventListener(
      'input',
      () => {
        el.textContent = '少字\u200d'
      },
      { once: true },
    ),
  )
  await assert.rejects(write(p, 'div', body, true), /未完整写入/)
})

test('Baijiahao separates the single cover from article text and turns off podcast generation', async (t) => {
  const p = await editor(
    t,
    'baijiahao',
    '<input placeholder="标题"><div class="ProseMirror" contenteditable=true></div>' +
      '<label><input type=checkbox checked id=podcast onchange="this.checked=true;setTimeout(()=>this.checked=false,250)">自动生成播客</label><label><input type=checkbox id=ai>采用AI生成内容</label>' +
      '<button onclick="document.querySelector(\'.cheetah-modal\').hidden=false">选择封面</button>' +
      '<div class="cheetah-modal" hidden>本地上传<input type=file accept="image/*" onchange="this.nextElementSibling.hidden=false"><canvas hidden></canvas>' +
      '<button onclick="this.parentElement.hidden=true;document.querySelector(\'img\').hidden=false">确定 (1)</button></div>' +
      '<div class="test-coverWrapper"><img class="test-coverImg" hidden src="https://img.example/cover"></div>' +
      "<button onclick=\"this.innerText='已投稿';document.querySelector('aside').innerText='提交成功，正在审核中...'\">发布</button><aside></aside>",
  )
  const d: Draft = {
    ...blank('article'),
    title,
    body,
    platforms: ['baijiahao'],
    variants: { baijiahao: { cover: 'demo', articleAi: '采用AI生成内容' } },
  }
  const target = resolved(d, 'baijiahao')
  let count = 0
  await publishPage(p, 'baijiahao', target, [picture], () => count++)
  assert.equal(count, 1)
  assert.equal(await p.locator('.ProseMirror').innerText(), body)
  assert.equal(await p.locator('#podcast').isChecked(), false)
  assert.equal(await p.locator('#ai').isChecked(), true)
  assert.equal(await p.locator('.test-coverImg').isVisible(), true)
})

test('Toutiao matches the new work after a save error without clicking publish again', async (t) => {
  let calls = 0
  const p = await editor(
    t,
    'toutiao',
    '<input placeholder="标题"><div class="ProseMirror" contenteditable=true></div><button>预览并发布</button><button onclick="this.dataset.n=Number(this.dataset.n||0)+1;document.querySelector(\'aside\').innerText=\'保存失败\'">确认发布</button><aside role=alert></aside>',
    () =>
      ++calls === 1
        ? '<div>暂无文章</div>'
        : '<div class="article-card"><a class="title" href="https://www.toutiao.com/item/12345/">' +
          title +
          '</a><span class="create-time">' +
          nowText() +
          '</span><div class="byte-tag">已发布</div></div>',
  )
  const proof: WorkLink[] = []
  await publishPage(
    p,
    'toutiao',
    { ...blank('article'), title, body },
    [],
    () => {},
    undefined,
    (v) => proof.push(v),
  )
  assert.equal(await p.getByText('确认发布').getAttribute('data-n'), '1')
  assert.deepEqual(proof, [{ workId: '12345', url: 'https://www.toutiao.com/article/12345' }])
})
test('management list evidence refuses stale, draft, ambiguous, mismatched and off-site cards', () => {
  const now = Date.now(),
    start = now - 2000
  const row = { title, url: 'https://www.toutiao.com/item/123/', accepted: true, time: nowText() }
  const check = (changes: Partial<typeof row>) =>
    newArticle('toutiao', title, [], [{ ...row, ...changes }], start, now)
  assert.equal(check({ accepted: false }), undefined)
  assert.equal(check({ title: title + 'a' }), undefined)
  assert.equal(check({ time: '2001-01-01 00:01' }), undefined)
  assert.equal(check({ url: 'https://not-toutiao.com/item/123/' }), undefined)
  assert.equal(newArticle('toutiao', title, [row], [row], start, now), undefined)
  assert.equal(newArticle('toutiao', title, [], [row, row], start, now), undefined)
  const review = { ...row, reviewing: true, url: 'https://mp.toutiao.com/profile_v4/graphic/preview' }
  assert.equal(newArticle('toutiao', title, [], [review], start, now), 'pending')
  assert.equal(newArticle('toutiao', title, [review], [row], start, now), undefined)
  assert.equal(
    newArticle(
      'zhihu',
      title,
      [],
      [{ ...row, url: 'https://zhuanlan.zhihu.com/p/321', time: '发布于 15 分钟前' }],
      start,
      now,
    ),
    undefined,
  )
})
