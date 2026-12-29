import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch } from '../src/browser.ts'
import { home, prepareStudio } from '../src/direct/web-sites.ts'
import type { Context } from '../src/direct/http.ts'

async function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'ig-compose-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const browser = await launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route('**/*', (route) =>
    route.request().url() === home('instagram')
      ? route.fulfill({ contentType: 'text/html', body: '<body></body>' })
      : route.abort(),
  )
  await page.goto(home('instagram'))
  const draft = (format: 'photo' | 'carousel' | 'reel' | 'story') => {
    const kind = format === 'reel' ? 'video' : 'photo'
    const files = Array.from({ length: format === 'carousel' ? 2 : 1 }, (_, i) => {
      const path = join(dir, i + (kind === 'photo' ? '.jpg' : '.mp4'))
      writeFileSync(path, 'test')
      return { path }
    })
    return {
      d: {
        format,
        text: format === 'story' ? '' : '试填\nTest 🟩',
        assets: files.map(() => ({ kind })),
      },
      files,
    } as Context
  }
  return { page, draft }
}

const postIcon =
  '<a role="link" tabindex="0" onclick="openPost()"><svg aria-label="Post" width="30" height="30"></svg></a>'
const composer = `
  <div role="dialog" id="composer" hidden>
    <input type="file" multiple accept="image/jpeg,video/mp4" onchange="preview(this)">
    <div role="button" hidden onclick="advance(this)">Next</div>
    <section hidden>
      <div role="textbox" contenteditable="true"></div>
      <button onclick="document.body.dataset.sent='yes'">Share</button>
    </section>
  </div>
  <script>
    function openPost() { document.querySelector('#composer').hidden = false }
    function preview(input) {
      document.body.dataset.files = input.files.length
      input.nextElementSibling.hidden = false
      if (input.files[0].name.endsWith('.mp4')) {
        document.body.insertAdjacentHTML('beforeend', '<div role="dialog" style="position:fixed;inset:0;background:white"><h2>Video posts are now shared as reels</h2><button onclick="this.parentElement.remove()">OK</button></div>')
      }
    }
    function advance(button) {
      if (!button.dataset.crop) button.dataset.crop = 'done'
      else { button.hidden = true; button.nextElementSibling.hidden = false }
    }
  </script>`

test('Instagram prepares photos, carousels and Reels through the icon and stops at Share', async (t) => {
  const { page, draft } = await fixture(t)
  for (const format of ['photo', 'carousel', 'reel'] as const) {
    await page.setContent(
      postIcon +
        composer +
        `
      <div role="dialog" style="position:fixed;inset:0;background:white">
        <h2>Turn on Notifications</h2><button>Turn On</button>
        <button onclick="this.parentElement.remove()">Not Now</button>
      </div>`,
    )
    const ctx = draft(format)
    await prepareStudio(page, 'instagram', ctx)
    assert.equal(await page.locator('body').getAttribute('data-files'), String(ctx.files.length))
    assert.equal(await page.getByRole('textbox').innerText(), ctx.d.text)
    assert.ok(await page.getByRole('button', { name: 'Share' }).isVisible())
    assert.equal(await page.locator('body').getAttribute('data-sent'), null)
  }
})

test('Instagram never uses an ordinary post upload for Stories', async (t) => {
  const { page, draft } = await fixture(t)
  for (const entry of [postIcon, '<button onclick="openPost()">Create</button>']) {
    await page.setContent(entry + composer)
    await assert.rejects(prepareStudio(page, 'instagram', draft('story')), /快拍/)
    assert.equal(await page.locator('body').getAttribute('data-files'), null)
  }
})

test('Instagram waits for the Create menu and leaves an existing caption intact', async (t) => {
  const { page, draft } = await fixture(t)
  await page.setContent(
    composer +
      `
    <button onclick="setTimeout(() => document.querySelector('nav').hidden = false, 100)">Create</button>
    <nav role="menu" hidden><button role="menuitem" onclick="openPost()">Post</button></nav>
    <article><button>Post</button></article>`,
  )
  await page.locator('[role=textbox]').evaluate((el) => {
    el.textContent = 'Existing'
  })
  await assert.rejects(prepareStudio(page, 'instagram', draft('photo')), /已有官网草稿/)
  assert.equal(await page.getByRole('textbox').innerText(), 'Existing')
  assert.equal(await page.locator('body').getAttribute('data-sent'), null)
})
