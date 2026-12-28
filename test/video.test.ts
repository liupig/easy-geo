import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import type { Browser } from 'playwright-core'
import { launch } from '../src/browser.ts'
import { blank, issues, type Account, type Media } from '../src/shared.ts'
import { chooseNoteType, clickNoteSubmit, finishNote } from '../src/platforms/xiaohongshu.ts'
import { finishKuaishou } from '../src/platforms/kuaishou.ts'
import { douyin } from '../src/platforms/douyin.ts'
import { resolve } from 'node:path'

let browser: Browser
before(async () => {
  browser = await launch()
})
after(async () => {
  await browser.close()
})

test('Bilibili uses the configured declaration, rejects invalid values and respects an explicit choice', () => {
  const account: Account = { id: 'bilibili', state: 'connected', message: '', updated: 1 }
  const media: Media = { id: 'm', kind: 'video', size: 20, name: 'clip.mp4' }
  const draft = {
    ...blank('video'),
    platforms: [account.id],
    media: ['m'],
    title: '标题',
    tags: ['MV'],
    original: true,
  }
  assert.deepEqual(issues(draft, [account], [media]), [])
  assert.deepEqual(issues({ ...draft, biliDeclaration: '未知声明' }, [account], [media]), [
    '哔哩哔哩 创作声明无效',
  ])
  const chosen = { ...draft, biliDeclaration: '含AI生成内容', biliCategory: '音乐' }
  assert.deepEqual(issues(chosen, [account], [media]), [])
  assert.deepEqual(issues({ ...chosen, biliCategory: 'bad' }, [account], [media]), ['B 站分区无效'])
})

test('XHS overlapping tabs and closed component select the enabled publish target without hitting save', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  await p.setContent(`
    <style>xhs-publish-btn{display:flex;height:60px;width:600px;position:fixed;bottom:0;left:80px}</style>
    <div class="creator-tab active" onclick="throw Error('tab click')">上传视频</div>
    <div class="creator-tab active" style="position:absolute;left:8px;top:8px">上传视频</div>
    <input type="file" accept=".mp4,.mov"><div>重新上传</div><input placeholder="填写标题"><div class="tiptap" contenteditable="true"></div>
    <xhs-publish-btn is-publish="true" submit-text="发布" submit-disabled="false" submit-loading="false"></xhs-publish-btn>
    <output></output>
    <script>
      const root=document.querySelector('xhs-publish-btn').attachShadow({mode:'closed'})
      for (const label of ['暂存离开','发布']){
        const b=document.createElement('button')
        b.innerText=label
        b.style.cssText='width:120px;margin:10px'
        b.onclick=()=>document.querySelector('output').innerText=label
        root.append(b)
      }
    </script>`)
  await chooseNoteType(p, true)
  const btn = await finishNote(p, { ...blank('video'), title: '测试', body: '介绍' }, [])
  await clickNoteSubmit(p, btn, true)
  assert.equal(await p.locator('output').innerText(), '')
  await clickNoteSubmit(p, btn, false)
  assert.equal(await p.locator('output').innerText(), '发布')
})
test('Kuaishou waits through re-upload prompt, closes only the tour, writes description and targets the footer', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  await p.setContent(`
    <button>发布作品</button><span>重新上传</span><i>上传中</i>
    <div role="alertdialog"><button aria-label="Skip" data-action="skip" onclick="this.parentNode.remove()">跳过</button></div>
    <div id="work-description-edit" placeholder="作品描述" contenteditable="true"></div><div>发布</div>`)
  const done = finishKuaishou(p, { ...blank('video'), title: '新标题', body: '介绍' })
  await p.waitForTimeout(400)
  assert.equal(await p.locator('#work-description-edit').innerText(), '')
  await p.locator('i').evaluate((e) => (e.textContent = '预览作品'))
  const btn = await done
  assert.equal(await p.getByRole('alertdialog').count(), 0)
  assert.match(await p.locator('#work-description-edit').innerText(), /介绍/)
  assert.equal(await btn.innerText(), '发布')
})
test('Douyin sets both missing cover slots without clicking unrelated completion prompts', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  await p.setContent(`
  <input type="file" accept="video/*"><span>上传成功</span>
  <input placeholder="填写标题"><div contenteditable="true" class="zone-container"></div>
  <button onclick="document.querySelector('output').innerText='wrong'">完成</button><output></output>
  <div class="cover"><img width=100 height=100 src="data:,">
  <button onclick="document.querySelector('[role=dialog]').hidden=false">选择封面</button><button>选择封面</button></div>
  <div role="dialog" hidden><span>设置横封面</span><i>横封面预览</i>
  <button onclick="document.querySelector('i').innerText='竖封面预览'">设置竖封面</button>
  <button onclick="this.parentNode.hidden=true;document.querySelector('.cover').remove()">完成</button></div><button>发布</button>`)
  const btn = await douyin.prepare(
    p,
    { ...blank('video'), title: '标题', body: '介绍' },
    [resolve('web/icons/zhihu.png')],
    () => assert.fail('unexpected submit'),
  )
  assert.equal(await btn.innerText(), '发布')
  assert.equal(await p.locator('.cover').count(), 0)
  assert.equal(await p.locator('output').innerText(), '')
})
