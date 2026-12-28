import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { launch, publishPage } from '../src/browser.ts'
import { blank, resolved, specFor } from '../src/shared.ts'
import { draft } from '../src/workspace/draft.ts'
import { checkLink } from '../src/workspace/work-link.ts'
import { confirmBiliDynamic, visibleBiliDynamic, writeBiliDynamic } from '../src/platforms/bilibili.ts'
import { videoResult } from '../src/platforms/videoChecks.ts'

const rules = 'https://t.bilibili.com/h5/dynamic/specification'
const create = '/x/dynamic/feed/create/dyn'
const workId = '1234567890123456789'
const url = 'https://t.bilibili.com/' + workId

test('Bilibili dynamic consent belongs to the user and is never inferred or sent to other targets', () => {
  const data = draft({ kind: 'photo', platforms: ['bilibili', 'weibo'], title: '图', body: '正文' })
  const field = specFor('bilibili', 'photo').fields.find((f) => f.key === 'biliDynamicRules')
  assert.equal(field?.owner, 'user')
  assert.ok(field?.hint?.includes(rules))
  assert.equal(resolved(data, 'bilibili').biliDynamicRules, undefined)
  assert.equal(resolved({ ...data, biliDynamicRules: true }, 'weibo').biliDynamicRules, undefined)
  assert.equal(resolved({ ...data, biliDynamicRules: true }, 'bilibili').biliDynamicRules, true)
  assert.throws(() => draft({ ...data, variants: { bilibili: { biliDynamicRules: true } } }))
  assert.throws(() => draft({ ...data, biliDynamicRules: 'true' }))
  assert.equal(
    videoResult('bilibiliDynamic', '/x/dynamic/feed/create/submit_check', {
      code: 0,
      data: { dyn_id_str: workId },
    }),
    undefined,
  )
  assert.equal(videoResult('bilibiliDynamic', create, { code: 0 }), undefined)
  assert.equal(
    videoResult('bilibiliDynamic', create, { code: 0, data: { dyn_id: Number(workId) } }),
    undefined,
  )
  assert.deepEqual(checkLink('bilibili', workId, url), { workId, url })
  assert.equal(checkLink('bilibili', '900', url), undefined)
})

test('Bilibili confirms only the official rules dialog, then captures a single dynamic creation receipt', async (t) => {
  const b = await launch()
  t.after(() => b.close())
  const p = await b.newPage()
  let sent = 0
  const dialog = `<div class="bili-dyn-specification-popup"><iframe src="${rules}"></iframe>
   <button class="bili-dyn-specification-popup__btn" onclick="fetch('https://api.bilibili.com${create}',{method:'POST'})">确认并发送</button>
   <button class="bili-dyn-specification-popup__btn">取消</button></div>`
  await p.route('**/*', (r) => {
    if (r.request().url() === 'https://api.bilibili.com' + create) {
      sent++
      return r.fulfill({
        headers: { 'access-control-allow-origin': '*' },
        json: { code: 0, data: { dyn_id_str: workId } },
      })
    }
    if (r.request().url().includes('/h5/'))
      return r.fulfill({ contentType: 'text/html;charset=utf-8', body: '<h1>哔哩哔哩动态使用规范</h1>' })
    return r.fulfill({
      contentType: 'text/html;charset=utf-8',
      body: `<div class="bili-dyn-publishing"><div contenteditable="true" class="bili-rich-textarea__inner"></div>
    <button onclick="document.getElementById('rules').hidden=false">发布</button></div><div hidden id="rules">${dialog}</div>`,
    })
  })
  await p.goto('https://t.bilibili.com/')
  await p.locator('#rules').evaluate((el) => el.removeAttribute('hidden'))
  await assert.rejects(confirmBiliDynamic(p), /本人同意/)
  await Promise.all([
    p.waitForEvent('framenavigated', { predicate: (f) => f.url().endsWith('/h5/other'), timeout: 5000 }),
    p.locator('iframe').evaluate((el) => el.setAttribute('src', '/h5/other')),
  ])
  await assert.rejects(confirmBiliDynamic(p, true), /无法核对/)
  assert.equal(sent, 0)
  await p.reload()
  const links: unknown[] = []
  await publishPage(
    p,
    'bilibili',
    { ...blank('post'), platforms: ['bilibili'], body: '上传测试', biliDynamicRules: true },
    [],
    () => {},
    undefined,
    (link) => links.push(link),
  )
  assert.equal(sent, 1)
  assert.deepEqual(links, [{ workId, url }])
})

test('Bilibili blocks text lost in nested nodes and verifies the full public post including attachment count', async (t) => {
  const b = await launch()
  t.after(() => b.close())
  const p = await b.newPage()
  await p.setContent(
    '<div class="bili-dyn-publishing"><div class="bili-rich-textarea__inner" contenteditable="true"></div></div>',
  )
  await assert.rejects(writeBiliDynamic(p.locator('[contenteditable]'), '第一行\n第二行'), /换行/)
  await p.route('**/*', (r) =>
    r.request().resourceType() === 'image'
      ? r.fulfill({ path: resolve('web/icons/zhihu.png'), contentType: 'image/png' })
      : r.fulfill({
          contentType: 'text/html;charset=utf-8',
          body: '<div class="bili-dyn-item"><div class="bili-dyn-content">第一行<br>第二行<div class="bili-album"><img src="/test.png"></div></div></div>',
        }),
  )
  await p.goto(url)
  const data = { ...blank('photo'), title: '第一行', body: '第二行', media: ['photo'] }
  assert.equal(await visibleBiliDynamic(p, url, data), true)
  assert.equal(await visibleBiliDynamic(p, url, { ...data, body: '其他正文' }), false)
  assert.equal(await visibleBiliDynamic(p, url, { ...data, media: [] }), false)
  assert.equal(await visibleBiliDynamic(p, url + '0', data), false)
})
