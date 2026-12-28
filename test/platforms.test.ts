import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import type { Browser } from 'playwright-core'
import { launch, publishPage } from '../src/browser.ts'
import { blank, type Kind, type Platform } from '../src/shared.ts'
import { adapters, browserAdapter } from '../src/platforms/index.ts'
import { zhihuDraftMatches } from '../src/platforms/zhihu.ts'
import { Expired, receipt, ready, StepError } from '../src/platforms/tools.ts'

let browser: Browser
before(async () => {
  browser = await launch()
})
after(async () => {
  await browser.close()
})

// Callback-free local fixtures. No request is allowed through to an external site.
async function pageFor(url: string, html: string) {
  const page = await browser.newPage({ serviceWorkers: 'block' })
  await page.route('**/*', (route) =>
    route.request().url() === url
      ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: html })
      : route.abort(),
  )
  await page.route('https://wx1.sinaimg.cn/fixture/*', (route) =>
    route.fulfill({ path: resolve('web/icons/zhihu.png'), contentType: 'image/png' }),
  )
  await page.goto(url)
  return page
}
const file = '<input type="file" accept="video/mp4" hidden><div>上传成功</div>'
const title = '<input placeholder="输入标题" class="title-input" id="post-title">'
const rich = '<div class="ProseMirror" contenteditable="true"></div>'
const btn = (s: string) =>
  "<button onclick=\"this.disabled=true;document.querySelector('output').textContent='发布成功'\">" +
  s +
  '</button>'
const fixtures: [Platform, Kind, string][] = [
  [
    'douyin',
    'video',
    file + title + '<div class="zone-container" contenteditable="true"></div>' + btn('发布'),
  ],
  [
    'xiaohongshu',
    'video',
    '<button class="creator-tab">上传视频</button>' + file + title + rich + btn('发布'),
  ],
  [
    'xiaohongshu',
    'photo',
    '<button class="creator-tab">上传图文</button><input type="file" accept="image/*" multiple><div class="img-preview"><img width="20" height="20"></div>' +
      title +
      rich +
      btn('发布'),
  ],
  ['kuaishou', 'video', file + '<textarea placeholder="作品描述"></textarea>' + btn('发布作品')],
  [
    'bilibili',
    'video',
    file +
      title +
      `<div class="cover-main"><div class="cover-empty">添加封面</div></div>
       <div class="cover-recommend-list"><button class="img-item-cover">第一帧</button><button class="img-item-cover" onclick="document.querySelector('.cover-empty').className='cover-img'">第二帧</button></div>
       <div class="bcc-select"><input readonly placeholder="请选择符合您视频内容的创作声明" onclick="this.nextElementSibling.hidden=false">
       <div class="bcc-select-option-list" hidden><button class="bcc-option" onclick="this.parentNode.previousElementSibling.value=this.innerText;this.parentNode.hidden=true">含AI生成内容</button></div></div>
       <div class="select-controller"><p class="select-item-cont" onclick="document.querySelector('.drop-list-v2-item').hidden=false">vlog</p></div>
       <button class="drop-list-v2-item" title="音乐" hidden onclick="document.querySelector('.select-item-cont').innerText=this.innerText">音乐</button>
       <div><input placeholder="输入标签" onkeydown="if(event.key==='Enter'){const chip=document.createElement('div');chip.innerText=this.value;this.before(chip);this.value=''}"></div><div class="ql-editor" contenteditable="true"></div>` +
      btn('立即投稿'),
  ],
  [
    'bilibili',
    'post',
    '<div class="bili-rich-textarea__inner" contenteditable="true"></div>' + btn('发布动态'),
  ],
  [
    'weibo',
    'photo',
    '<textarea placeholder="有什么新鲜事"></textarea><input type="file" accept="image/png" onchange="document.querySelector(\'.picList\').appendChild(new Image()).src=\'https://wx1.sinaimg.cn/fixture/upload.png\'"><div class="picList"></div>' +
      btn(' 发送 '),
  ],
  [
    'bilibili',
    'photo',
    `<div class="bili-rich-textarea__inner" contenteditable="true"></div>
     <input type="file" accept="image/png" onchange="document.querySelector('.bili-dyn-publishing__pictures img').hidden=false">
     <div class="bili-dyn-publishing__pictures"><img width="20" height="20" hidden></div>` +
      btn('发布动态'),
  ],
  ['weibo', 'post', '<textarea placeholder="有什么新鲜事"></textarea>' + btn('发送')],
  [
    'zhihu',
    'article',
    title +
      '<div class="public-DraftEditor-content" contenteditable="true"></div><button onclick="this.nextElementSibling.hidden=false">发布</button><div class="PublishPanel" hidden>' +
      btn('发布文章') +
      '</div>',
  ],
  ['toutiao', 'article', title + rich + '<button>预览并发布</button>' + btn('确认发布')],
  [
    'csdn',
    'article',
    '<div class="article-bar__title">' +
      title +
      '</div><div class="editor__inner" contenteditable="true"></div><button onclick="this.nextElementSibling.hidden=false">发布文章</button><div class="modal" hidden><input type="radio" id="original" value="original"><label for="original">原创</label>' +
      '<div class="creation-statement-select"><input readonly value="个人观点，仅供参考" onclick="this.nextElementSibling.hidden=false"><ul hidden><li class="el-select-dropdown__item" onclick="this.parentElement.previousElementSibling.value=this.innerText;this.parentElement.hidden=true"><span>无声明</span></li></ul></div>' +
      '<span>文章标签</span><textarea placeholder="文章摘要">默认摘要</textarea><input placeholder="文章标签"><div class="tag-list"><span>测试</span></div>' +
      btn('确认发布') +
      '</div>',
  ],
  [
    'juejin',
    'article',
    title +
      '<div class="cm-content" contenteditable="true"></div><button>发布</button><span>前端</span><textarea placeholder="请输入摘要"></textarea><input placeholder="文章标签"><div class="tag-list"><span>测试</span></div>' +
      btn('确定并发布'),
  ],
  ['cnblogs', 'article', title + '<textarea formcontrolname="body"></textarea>' + btn('发布随笔')],
]

for (const [id, kind, html] of fixtures) {
  test('offline editor fixture: ' + id + ' ' + kind, { timeout: 20000 }, async (t) => {
    const adapter = browserAdapter(id)
    const url = adapter.otherUrl?.(kind) ?? adapter.url
    const p = await pageFor(url, '<!doctype html><meta charset="UTF-8">' + html + '<output></output>')
    t.after(() => p.close())
    const d = {
      ...blank(kind),
      platforms: [id],
      title: kind === 'post' ? '' : '标题',
      body: '你好，世界',
      tags: ['测试'],
      category: '前端',
      original: true,
      biliDeclaration: '含AI生成内容',
      biliCategory: '音乐',
      biliCover: 2,
      summary: '专门为该站生成的摘要',
    }
    let marks = 0
    await publishPage(
      p,
      id,
      d,
      kind === 'video' || kind === 'photo' ? [resolve('web/icons/zhihu.png')] : [],
      () => {
        marks++
      },
    )
    assert.equal(marks, 1)
    if (id === 'csdn') {
      assert.equal(await p.locator('#original').isChecked(), true)
      assert.equal(await p.locator('.creation-statement-select input').inputValue(), '无声明')
    }
    if (id === 'csdn' || id === 'juejin')
      assert.equal(await p.locator('textarea[placeholder*=摘要]').inputValue(), d.summary)
    if (id === 'bilibili' && kind === 'video') {
      assert.equal(await p.locator('.bcc-select input').inputValue(), '含AI生成内容')
      assert.equal(await p.locator('.select-item-cont').innerText(), '音乐')
      assert.equal(await p.locator('.cover-img').count(), 1)
    }
    assert.equal(await p.locator('output').innerText(), '发布成功')
    const text = await p
      .locator('[contenteditable],textarea')
      .first()
      .evaluate((e) => (e instanceof HTMLTextAreaElement ? e.value : e.textContent))
    assert.match(text || '', /你好，世界/)
    if (kind === 'video' || kind === 'photo')
      assert.equal(
        await p.locator('input[type=file]').evaluate((el) => (el as HTMLInputElement).files?.length),
        1,
      )
  })
}
test('Bilibili keeps the first frame when the uploader selects it automatically', async (t) => {
  const adapter = browserAdapter('bilibili')
  const html = fixtures.find(([id, kind]) => id === 'bilibili' && kind === 'video')![2]
  const p = await pageFor(
    adapter.url,
    html.replace(
      'class="img-item-cover">第一帧',
      `class="img-item-cover" onclick="this.dataset.clicked='yes'">第一帧`,
    ) +
      `<script>document.querySelector('input[type=file]').onchange = () =>
        setTimeout(() => document.querySelector('.cover-empty').className='cover-img', 180)</script>`,
  )
  t.after(() => p.close())
  await adapter.prepare(
    p,
    {
      ...blank('video'),
      platforms: ['bilibili'],
      title: '封面',
      body: '简介',
      tags: ['测试'],
      biliCover: 1,
      biliDeclaration: '含AI生成内容',
    },
    [resolve('web/icons/zhihu.png')],
    () => assert.fail('不应提交'),
  )
  assert.equal(await p.locator('.cover-img').count(), 1)
  assert.equal(await p.locator('[data-clicked]').count(), 0)
})
test('Zhihu rejects a stale cloud draft missing the last picture or paragraph', async (t) => {
  const p = await pageFor(
    'https://zhuanlan.zhihu.com/p/12345678/edit',
    title + '<div class="public-DraftEditor-content" contenteditable="true"></div>',
  )
  t.after(() => p.close())
  await p.route('https://pic1.zhimg.com/fixture/*', (route) =>
    route.fulfill({ path: resolve('web/icons/zhihu.png'), contentType: 'image/png' }),
  )
  await p.locator('input').fill('文章')
  const body =
    '开头\n\n![甲](media:ac263dd6-6fbb-401b-8656-f94054ced16c)\n\n中段\n\n![乙](media:a7ed7063-d730-4c82-b78a-d5fb6131b49a)\n\n结尾'
  const prefix = '<p>开头</p><img src="https://pic1.zhimg.com/fixture/a"><p>中段</p>'
  const both = prefix + '<img src="https://pic1.zhimg.com/fixture/b">'
  for (const [html, matches] of [
    [prefix, false],
    [both, false],
    [both + '<p>结尾</p>', true],
  ] as const) {
    await p.locator('[contenteditable]').evaluate(async (e, text) => {
      e.innerHTML = text
      await Promise.all(Array.from(e.querySelectorAll('img'), (i) => i.decode()))
    }, html)
    assert.equal(await zhihuDraftMatches(p, '文章', body), matches)
    assert.equal(await zhihuDraftMatches(p, '错误标题', body), false)
  }
})
test('logged out page cannot submit, body and drafts are not receipts', async (t) => {
  const url = adapters.kuaishou.url
  const p = await pageFor(
    url,
    file +
      '<button>立即登录</button><div contenteditable="true">发布成功</div><span>草稿保存成功</span>',
  )
  t.after(() => p.close())
  assert.equal(await ready(p, adapters.kuaishou, url), false)
  await assert.rejects(
    publishPage(p, 'kuaishou', blank('video'), [], () => assert.fail('commit')),
    Expired,
  )
  await assert.rejects(receipt(p, adapters.kuaishou, url, 400), StepError)
})
