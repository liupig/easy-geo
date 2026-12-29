import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { join, resolve } from 'node:path'
import { mkdirSync, mkdtempSync, copyFileSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import sharp from 'sharp'
import type { Browser, Page } from 'playwright-core'
import { launch } from '../src/browser.ts'
import { server } from '../src/server.ts'
import { blank, issues, mediaIds, resolved, catalog, type Platform } from '../src/shared.ts'
import { browserAdapter } from '../src/platforms/index.ts'
import { articlePreview, inlineIds, replaceImages } from '../src/workspace/format.ts'
import { planMarkdown, importMarkdown, matchImage } from '../src/workspace/markdown-import.ts'
import { checkJuejinPublishing } from '../src/platforms/juejin.ts'
import { writeCsdnMarkdown } from '../src/platforms/csdn.ts'
import { writePositioned } from '../src/workspace/article-media.ts'

const a = randomUUID(),
  b = randomUUID()
const article = [
  '# 一篇含图的稿件',
  '',
  '首段',
  '![猫](./图片/猫 1.png "首图")',
  '中间 ![同图](./图片/猫%201.png) 结束',
  '',
  '![尾][pic]',
  '',
  '[pic]: assets/end.webp',
  '',
  '\x60![代码](missing.png)\x60',
  '',
  '~~~md',
  '![示例](no.jpg)',
  '~~~',
].join('\n')
const body = importMarkdown(article, 'article', [a, b]).body
let browser: Browser
before(async () => {
  browser = await launch()
})
after(async () => {
  await browser.close()
})

test('Markdown import keeps positions, repeated uses, references, escaped images, quoted paths and literal examples', () => {
  const plan = planMarkdown(article, 'article')
  assert.deepEqual(plan.paths, ['./图片/猫 1.png', 'assets/end.webp'])
  assert.equal(plan.title, '一篇含图的稿件')
  assert.equal(plan.images.length, 3)
  assert.deepEqual(inlineIds(body), [a, b])
  const converted = replaceImages(
    body,
    new Map([
      ['media:' + a, 'https://asset.example/a.jpg'],
      ['media:' + b, 'https://asset.example/b.png'],
    ]),
  )
  assert.deepEqual(
    articlePreview(converted).images.map((x) => x.src),
    ['https://asset.example/a.jpg', 'https://asset.example/a.jpg', 'https://asset.example/b.png'],
  )
  assert.ok(converted.includes('首段\n![猫](https://asset.example/a.jpg "首图")\n中间'))
  assert.ok(
    converted.includes('![示例](no.jpg)') &&
      converted.includes('![代码](missing.png)') &&
      !converted.includes('assets/end.webp'),
  )
  const two =
    '> ![说明](<相册/云 (1).jpg> "图")\n\n<img alt="第二张" src="images/图2.png" onerror="oops()">'
  assert.deepEqual(planMarkdown(two, 'article').paths, ['相册/云 (1).jpg', 'images/图2.png'])
  assert(!importMarkdown(two, 'article', [a, b]).body.includes('onerror'))
  const same = '\x60![图](a.jpg)\x60 ![图](a.jpg) \\![图](a.jpg)'
  assert.equal(
    importMarkdown(same, 'article', [a]).body,
    '\x60![图](a.jpg)\x60 ![图](media:' + a + ') \\![图](a.jpg)',
  )
  assert.deepEqual(planMarkdown('![a](C:\\图\\a.jpg) ![b](file:///C:/相册/b.png)', 'article').paths, [
    'C:/图/a.jpg',
    'C:/相册/b.png',
  ])
  assert.equal(articlePreview('首段\n中段\n![a](a.png)').images[0].line, 3)
  const table = '|示例|图片|\n|---|---|\n|\x60![图](a.jpg)\x60|![图](a.jpg)|'
  assert.equal(
    importMarkdown(table, 'article', [a]).body,
    table.replace('|![图](a.jpg)|', '|![图](media:' + a + ')|'),
  )
  assert.equal(importMarkdown('[![图](a.jpg)](a.jpg)', 'article', [a]).body, '![图](media:' + a + ')')
  assert.equal(
    importMarkdown('[![图](a.jpg)](https://example.org)', 'article', [a]).body,
    '[![图](media:' + a + ')](https://example.org)',
  )
  assert.throws(() => planMarkdown('![图](a 1.svg)', 'article'), /格式/)
  const photo = importMarkdown(article, 'photo', [a, b])
  assert.deepEqual(photo.media, [a, b])
  assert(!photo.body.includes('media:') && !photo.body.includes('猫 1.png'))
  assert.throws(() => planMarkdown('![a](https://test.invalid/one.png)', 'photo'), /本地图片/)
  assert.throws(
    () => planMarkdown(Array.from({ length: 10 }, (_, i) => '![图](' + i + '.png)').join('\n'), 'photo'),
    /最多 9/,
  )
  const leaf = (p: string) => ({ name: p.split('/').at(-1)!, webkitRelativePath: p })
  const files = ['root/pics/1.jpg', 'root/文档/1.jpg'].map(leaf)
  assert.equal(matchImage('../pics/1.jpg', 'root/文档/稿件.md', files), files[0])
  assert.equal(matchImage('./1.jpg', 'root/文档/稿件.md', files), files[1])
  assert.equal(matchImage('./absent.jpg', 'root/文档/稿件.md', files), undefined)
  assert.throws(() => matchImage('../../outside.png', 'root/文档/稿件.md', files), /目录/)
})

test('article validation covers all domestic destinations, original IDs stay in their own platform variant', () => {
  const platforms = catalog
    .filter((x) => x.region === 'cn' && x.kinds.includes('article'))
    .map((p) => p.id)
  assert.equal(platforms.length, 11)
  const data = {
    ...blank('article'),
    title: '校验本地插图',
    tags: ['数据库'],
    category: '后端',
    body,
    platforms,
    variants: { zhihu: { body: '![替换图](media:' + b + ')' } },
  }
  const accounts = platforms.map((id) => ({ id, state: 'connected' as const, message: '', updated: 1 }))
  const assets = [a, b].map((id) => ({ id, name: 'image.png', size: 60, kind: 'photo' as const }))
  assert.deepEqual(issues(data, accounts, assets), [])
  assert.deepEqual(mediaIds(resolved(data, 'zhihu')), [b])
  assert.deepEqual(mediaIds(resolved(data, 'juejin')), [a, b])
  assert.ok(
    issues({ ...data, body: '![图](图/缺失.png)' }, accounts, assets).some((m) => m.includes('未导入')),
  )
  assert.ok(issues(data, accounts, assets.slice(0, 1)).some((m) => m.includes('图片缺失')))
})

test(
  'directory picker and CLI copy only referenced images and never submit a job',
  { timeout: 45000 },
  async (t) => {
    const home = mkdtempSync(join(tmpdir(), 'geo-local-md-'))
    const folder = join(home, '稿件')
    mkdirSync(join(folder, '图片'), { recursive: true })
    mkdirSync(join(folder, 'assets'))
    const mdFile = join(folder, '本地.md')
    writeFileSync(mdFile, article)
    copyFileSync('web/icons/zhihu.png', join(folder, '图片', '猫 1.png'))
    copyFileSync('web/icons/zhihu.png', join(folder, '未引用.png'))
    await sharp('web/icons/zhihu.png')
      .webp()
      .toFile(join(folder, 'assets', 'end.webp'))
    const svc = server(join(home, '.easy-geo'), 17651, {
      login: async () => assert.fail(),
      verify: async (_, s) => s,
      publish: async () => assert.fail('unexpected post'),
      close: async () => {},
    })
    const host = await svc.app.listen({ host: '127.0.0.1', port: 17651 })
    const p = await browser.newPage({ viewport: { width: 1280, height: 850 } })
    t.after(async () => {
      await p.close()
      await svc.app.close()
      rmSync(home, { force: true, recursive: true })
    })
    p.setDefaultTimeout(7000)
    const click = (name: string) => p.getByRole('button', { name, exact: true }).click()
    await p.goto(host)
    await click('文章')
    await click('导入 Markdown')
    const modal = p.getByRole('region', { name: '导入 Markdown' })
    await modal.getByLabel('选择 MD 或补充图片').setInputFiles(mdFile)
    await modal
      .getByText(/缺少图片/)
      .first()
      .waitFor()
    assert(await modal.getByRole('button', { name: '导入到编辑器' }).isDisabled())
    await modal.getByLabel('选择稿件文件夹').setInputFiles(folder)
    await modal.getByText(/匹配 2 \/ 2/).waitFor()
    await p.setViewportSize({ width: 375, height: 760 })
    assert(
      await modal.evaluate(
        (d) => d.scrollWidth <= d.clientWidth + 1 && d.getBoundingClientRect().right <= innerWidth,
      ),
    )
    await p.setViewportSize({ width: 1280, height: 850 })
    await modal.getByRole('button', { name: '导入到编辑器' }).click()
    await modal.waitFor({ state: 'hidden' })
    await p.locator('.md-proof summary').click()
    await p.locator('.md-proof img').nth(2).waitFor()
    assert.equal(await p.locator('.md-proof img').count(), 3)
    assert.deepEqual(
      await p.locator('.md-proof img').evaluateAll((els) => els.map((el) => el.getAttribute('alt'))),
      ['猫', '同图', '尾'],
    )
    await click('保存草稿')
    await p.getByText(/已保存文章/).waitFor()
    const d = svc.store.drafts().find((x) => x.kind === 'article')!
    assert.equal(d.title, '一篇含图的稿件')
    assert.equal(inlineIds(d.body).length, 2)
    assert.equal(svc.store.db.prepare('SELECT count(*) n FROM media').get()!.n, 2)
    await p.reload()
    await click('文章')
    await p.locator('.md-proof summary').click()
    await p.locator('.md-proof img').nth(2).waitFor()
    await click('图文')
    await click('导入 Markdown')
    await modal.getByLabel('选择稿件文件夹').setInputFiles(folder)
    await modal.getByText(/匹配 2 \/ 2/).waitFor()
    await modal.getByRole('button', { name: '导入到编辑器' }).click()
    await modal.waitFor({ state: 'hidden' })
    await click('保存草稿')
    await p.getByText(/已保存图文/).waitFor()
    const photo = svc.store.drafts().find((x) => x.kind === 'photo')!
    assert.equal(photo.media.length, 2)
    assert(!photo.body.includes('assets/end.webp'))
    const cli = join(home, 'geo.mjs')
    writeFileSync(
      cli,
      readFileSync('skills/easy-geo/scripts/geo.mjs', 'utf8').replaceAll(
        '127.0.0.1:17321',
        '127.0.0.1:17651',
      ),
    )
    const target = join(home, 'ready.json')
    const invoke = (name: string, output: string) =>
      promisify(execFile)(process.execPath, [cli, 'import-md', name, output], {
        env: { ...process.env, USERPROFILE: home, HOME: home },
        windowsHide: true,
      })
    const out = await invoke(mdFile, target)
    assert.equal(JSON.parse(out.stdout).copied, 2)
    assert.equal(inlineIds(JSON.parse(readFileSync(target, 'utf8')).body).length, 2)
    const escape = join(folder, 'escape.md')
    writeFileSync(escape, '![越界](../outside.png)')
    await assert.rejects(invoke(escape, join(home, 'invalid.json')), /目录/)
    assert.equal(svc.store.history().length, 0)
  },
)

const heading = '<input id="title" placeholder="请输入标题">'
const rich = '<div class="ProseMirror" contenteditable=true></div>'
const button = '<button>发布</button>'
const pageBody: Record<string, string> = {
  zhihu:
    heading +
    '<div class="public-DraftEditor-content" contenteditable=true></div><button onclick="this.nextElementSibling.hidden=false">发布</button><div class="PublishPanel" hidden><button>确认发布</button></div>',
  toutiao:
    heading +
    rich +
    '<button onclick="this.nextElementSibling.hidden=false">预览并发布</button><button hidden>确认发布</button>',
  penguin: heading + rich + button,
  netease: heading + rich + button,
  sohu: heading + rich + button,
  baijiahao: heading + rich + button,
  wechat: '<div class="title-editor__input">' + rich + '</div>' + rich + '<button>保存为草稿</button>',
  jianshu: '<button>新建文章</button>' + heading + '<textarea id="arthur-editor"></textarea>' + button,
  cnblogs: heading + '<textarea formcontrolname="body"></textarea><button>发布随笔</button>',
  csdn:
    '<div class="article-bar__title">' +
    heading +
    '</div><pre contenteditable=true class="editor__inner"></pre><button onclick="this.nextElementSibling.hidden=false">发布文章</button><div hidden class="modal"><input type=radio id=original value=original checked><label for=original>原创</label><div class="creation-statement-select"><input value="无声明" readonly></div><span>文章标签</span><input placeholder="添加标签"><div class="tag-list"><span>数据库</span></div><button>确认发布</button></div>',
  juejin:
    '<input class="title-input"><div class="CodeMirror"><textarea></textarea></div><button>发布</button><span>后端</span><input placeholder="搜索标签"><div class="tag-list"><span>数据库</span></div><button>确定并发布</button>',
}
const png = resolve('web/icons/zhihu.png'),
  other = resolve('web/icons/toutiao.png')
const illustrated =
  '![头图](media:' +
  a +
  ')\n\n第一段正文。\n\n![中图](media:' +
  b +
  ')\n\n第二段正文。\n\n![尾图](media:' +
  a +
  ')'
for (const id of Object.keys(pageBody) as Platform[]) {
  test('offline article image order and remote confirmation · ' + id, { timeout: 26000 }, async (t) => {
    const p = await browser.newPage({ serviceWorkers: 'block' })
    t.after(() => p.close())
    const adapter = browserAdapter(id)
    p.setDefaultTimeout(4000)
    await p.route('**/*', (r) =>
      r.request().resourceType() === 'document'
        ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: pageBody[id] })
        : r.abort(),
    )
    await p.goto(adapter.url)
    const isMd = ['cnblogs', 'jianshu', 'csdn', 'juejin'].includes(id)
    await p.evaluate(
      ({ isMd, platform }) => {
        const cm = document.querySelector('.CodeMirror') as any
        if (cm)
          cm.CodeMirror = {
            getValue() {
              return cm.querySelector('textarea').value
            },
            setValue(value: string) {
              cm.querySelector('textarea').value = value
            },
          }
        document.addEventListener('paste', (event) => {
          const file = event.clipboardData?.files[0]
          if (!file) return
          event.preventDefault()
          const root = event.target as HTMLElement
          const url = 'https://images.example.org/' + file.size + '.png'
          if (isMd) {
            const ref = '![临时图片](' + url + ')\n'
            if (root instanceof HTMLTextAreaElement) root.value += ref
            else root.textContent += ref
          } else {
            const img = document.createElement('img')
            img.src = 'blob:local-preview'
            root.appendChild(img)
            setTimeout(() => (img.src = url), 100)
          }
        })
      },
      { isMd, platform: id },
    )
    const draft = {
      ...blank('article'),
      platforms: [id],
      body: illustrated,
      title: '正文插图顺序检查',
      tags: ['数据库'],
      category: '后端',
    }
    const target = await adapter.prepare(p, draft, [png, other], () => {})
    assert(await target.isVisible())
    const sources = [png, other, png].map(
      (f) => 'https://images.example.org/' + readFileSync(f).length + '.png',
    )
    const observed = isMd
      ? articlePreview(
          await p
            .locator('.editor__inner,textarea')
            .first()
            .evaluate((el) => (el instanceof HTMLTextAreaElement ? el.value : (el.textContent ?? ''))),
        ).images.map((i) => i.src)
      : await p.locator('img').evaluateAll((imgs) => imgs.map((el) => (el as HTMLImageElement).src))
    assert.deepEqual(observed, sources)
    assert(!(await p.locator('body').innerText()).includes('media:'))
  })
}
test('Juejin checks the visible phone-binding requirement before starting a post', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  await p.setContent('<div class="modal-mask"><p>您需要绑定手机号后才可在社区内发布内容。</p></div>')
  await assert.rejects(checkJuejinPublishing(p, 500), /掘金要求先绑定手机号/)
  await p.locator('.modal-mask').evaluate((el) => el.setAttribute('hidden', ''))
  await checkJuejinPublishing(p, 200)
})

test('CSDN rejects flattened lines and missing preview images before opening publish settings', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  const body = '## 插图前\n\n两段正文\n\n\x60\x60\x60sql\nSELECT 1;\n\x60\x60\x60'
  await p.setContent(
    '<pre class="editor__inner" contenteditable=true onkeydown="if(event.key===\'Enter\')event.preventDefault()"></pre>',
  )
  const editor = p.locator('pre')
  await assert.rejects(writeCsdnMarkdown(editor, body), /换行/)
  await p.setContent(
    '<pre class="editor__inner" contenteditable=true></pre><div class="preview__inner-2 markdown_views">图片丢失</div>',
  )
  await writeCsdnMarkdown(editor, body)
  await assert.rejects(
    writeCsdnMarkdown(editor, '![图](https://images.example.org/missing.jpg)'),
    /预览/,
  )
})

test('CSDN pastes indented code and blank lines through the CLEdit text handler', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  await p.setContent(
    '<pre class="editor__inner" contenteditable=true><span class="cledit-section">temporary uploaded link</span></pre>',
  )
  const target = p.locator('pre')
  await target.evaluate((el) => {
    el.addEventListener('paste', (e) => {
      e.preventDefault()
      const block = document.createElement('span')
      block.className = 'cledit-section'
      block.textContent = (e as ClipboardEvent).clipboardData!.getData('text/plain')
      el.replaceChildren(block)
    })
  })
  const code = '## 示例\n\n~~~js\nfunction f(t) {\n  const k = 2 * t\n  return k\n}\n~~~\n\n结束'
  await writeCsdnMarkdown(target, code)
  assert.equal(await target.locator('.cledit-section').textContent(), code)
})

test('Baijiahao verifies both sides of an inserted image without counting editor controls', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  await p.route('**/*', (r) => r.fulfill({ path: png, contentType: 'image/png' }))
  await p.setContent('<div class="edui-body-container" contenteditable=true></div>')
  const editor = p.locator('.edui-body-container')
  const insert = async (file: string) => {
    assert.equal(file, png)
    await editor.evaluate((el) => {
      el.insertAdjacentHTML(
        'beforeend',
        '<p><img src="https://images.example.org/1.png"><span class="bjh-image-func-wrapper">编辑 搜图</span></p>' +
          '<p class="bjh-image-caption" data-bjh-caption-text="输入图片描述">输入图片描述</p><p>\u200d</p>',
      )
    })
  }
  await writePositioned(editor, '前段\n\n![插图](media:' + a + ')\n\n后段', [png], 2500, insert)
  assert.equal(await editor.locator('img').count(), 1)
})

test('Toutiao ignores the noneditable widget only, never overwrites text that resembles it', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  await p.route('**/*', (r) => r.fulfill({ path: png, contentType: 'image/png' }))
  const editor = p.locator('.ProseMirror')
  await p.setContent('<div class="ProseMirror" contenteditable=true><p>请输入正文</p></div>')
  await assert.rejects(writePositioned(editor, '![图](media:' + a + ')', [png], 900), /已有内容/)
  await p.setContent(
    '<div class="ProseMirror" contenteditable=true><p><span class="syl-placeholder ProseMirror-widget" contenteditable=false>请输入正文</span><br></p></div>',
  )
  await p.evaluate(() =>
    document.addEventListener('paste', (event) => {
      event.preventDefault()
      const card = document.createElement('div')
      card.contentEditable = 'false'
      card.innerHTML =
        '<templ hidden><div class="pgc-img"><img src="https://images.example.org/1.png"></div></templ><mask><div class="pgc-image"><div class="img-loading-container"><img src="https://images.example.org/1.png"></div><span>编辑搜图</span></div></mask>'
      document.querySelector('.ProseMirror')!.appendChild(card)
      setTimeout(() => card.querySelector('.img-loading-container')?.classList.add('success'), 320)
    }),
  )
  await writePositioned(editor, '![图](media:' + a + ')', [png], 1300)
  assert.equal(await editor.locator('img').count(), 2)
  assert.equal(await editor.locator('img:visible').count(), 1)
  assert.equal(await editor.locator('.img-loading-container.success').count(), 1)
})

test('remote URL required and misplaced images fail closed', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  await p.route('**/*', (r) => r.abort())
  await p.setContent('<div contenteditable="true"></div>')
  const el = p.locator('[contenteditable=true]')
  await p.evaluate(() =>
    document.addEventListener('paste', (e) => {
      e.preventDefault()
      const img = document.createElement('img')
      img.src = 'blob:local'
      document.querySelector('div')!.append(img)
    }),
  )
  await assert.rejects(writePositioned(el, '![图](media:' + a + ')', [png], 500), /平台地址/)
  await p.setContent(
    '<div contenteditable="true" onpaste="event.preventDefault();this.insertAdjacentHTML(\'afterbegin\',\'<img src=https://example.org/image.png>\')"></div>',
  )
  await assert.rejects(writePositioned(el, '图前文字\n\n![图](media:' + a + ')', [png], 1500), /顺序/)
})

// The live editor handles Return itself and stores all lines in a direct text node.
async function setupBiliEditor(p: Page) {
  await p.locator('.bili-rich-textarea__inner').evaluate((el) => {
    const editor = el as HTMLElement
    editor.style.whiteSpace = 'pre-wrap'
    editor.onkeydown = (event) => {
      if (event.key !== 'Enter') return
      event.preventDefault()
      editor.textContent = (editor.textContent || '') + '\n\u200b'
      getSelection()!.selectAllChildren(editor)
      getSelection()!.collapseToEnd()
    }
  })
}

test('Bilibili waits for each background thumbnail to finish and keeps an existing draft', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  await p.setContent(`<div class="bili-dyn-publishing">
    <div class="bili-rich-textarea__inner" contenteditable="true"></div>
    <button class="bili-dyn-publishing__tools__item pic">图片</button><button>发布</button></div>`)
  await setupBiliEditor(p)
  await p.locator('.pic').evaluate((button) => {
    button.addEventListener('click', () => {
      const input = document.createElement('input')
      input.type = 'file'
      input.multiple = true
      input.accept = 'image/*'
      input.onchange = () => {
        for (const f of Array.from(input.files!)) {
          const tile = document.createElement('div')
          tile.className = 'bili-pics-uploader__item'
          tile.textContent = f.name
          tile.appendChild(
            Object.assign(document.createElement('div'), {
              className: 'bili-pics-uploader-item-preview__pic',
            }),
          )
          button.parentElement!.appendChild(tile)
          setTimeout(() => tile.classList.add('success'), 460)
        }
      }
      input.click()
    })
  })
  const adapter = browserAdapter('bilibili')
  const d = { ...blank('photo'), title: '动效手记', body: '两张定格' }
  const target = await adapter.prepare(p, d, [png, other], () => {})
  assert.equal(await target.innerText(), '发布')
  assert.equal(
    (await p.locator('.bili-rich-textarea__inner').textContent())?.replace(/\u200b/g, ''),
    '动效手记\n两张定格',
  )
  assert.equal(await p.locator('.bili-pics-uploader__item.success').count(), 2)
  await assert.rejects(
    adapter.prepare(p, d, [png], () => {}),
    /已有文字或配图/,
  )
})

for (const id of ['weibo', 'bilibili', 'xiaohongshu'] as const) {
  test(
    'offline gallery receives the deduplicated local files in Markdown order · ' + id,
    { timeout: 12000 },
    async (t) => {
      const p = await browser.newPage({ serviceWorkers: 'block' })
      t.after(() => p.close())
      const adapter = browserAdapter(id)
      const input = '<input type=file accept="image/*" multiple>'
      const compose =
        id === 'weibo'
          ? '<textarea placeholder="新鲜事"></textarea><button>发送</button>'
          : heading +
            '<div class="tiptap bili-rich-textarea__inner" contenteditable=true></div>' +
            button
      await p.route('**/*', (r) =>
        r.request().resourceType() === 'document'
          ? r.fulfill({
              contentType: 'text/html; charset=utf-8',
              body:
                input +
                compose +
                '<div class="picList img-preview bili-dyn-publishing__pictures"></div>',
            })
          : r.request().resourceType() === 'image'
            ? r.fulfill({ path: png, contentType: 'image/png' })
            : r.abort(),
      )
      await p.goto(adapter.url)
      if (id === 'bilibili') await setupBiliEditor(p)
      await p.locator('input[type=file]').evaluate((el) =>
        el.addEventListener('change', () => {
          for (const f of Array.from((el as HTMLInputElement).files!)) {
            const image = document.createElement('img')
            image.src = 'https://images.example.org/' + f.size + '.png'
            document.querySelector('.picList')!.appendChild(image)
          }
        }),
      )
      const draft = {
        ...blank('photo'),
        platforms: [id],
        ...importMarkdown(
          '# 配图顺序\n\n首段 ![1](图/1.png) 中间 ![2](2.png) 尾图 ![重复](图/1.png)',
          'photo',
          [b, a],
        ),
      }
      const files = mediaIds(draft).map((mid) => (mid === a ? png : other))
      const target = await adapter.prepare(p, draft, files, () => {})
      assert(await target.isVisible())
      assert.deepEqual(
        await p
          .locator('input[type=file]')
          .evaluate((e) => Array.from((e as HTMLInputElement).files!).map((f) => f.name)),
        ['toutiao.png', 'zhihu.png'],
      )
      assert.equal(await p.locator('.picList img').count(), 2)
      assert(!draft.body.includes('!['))
    },
  )
}
