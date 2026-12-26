import { launch } from '../src/browser.ts'
import { adapters } from '../src/platforms/index.ts'
import { ready, exact, loginURL, sleep } from '../src/platforms/tools.ts'

// Only visit public entry points. Do not load existing sessions or enter account details.
const browser = await launch()
async function probe(id: keyof typeof adapters) {
  const a = adapters[id]
  const p = await browser.newPage({ locale: 'zh-CN', acceptDownloads: false })
  try {
    await p.goto(a.url, { waitUntil: 'domcontentloaded', timeout: 40000 })
    const deadline = Date.now() + 20000
    let clicked = false
    while (Date.now() < deadline) {
      if (a.loginButton && !clicked && (await exact(p, a.loginButton).isVisible())) {
        await exact(p, a.loginButton).click({ timeout: 5000 })
        clicked = true
        await sleep(1500)
      }
      const gate =
        loginURL(p.url()) ||
        (await exact(p, /^(验证码登录|短信登录|扫码登录|立即登录|登录\/注册)$/).isVisible())
      if (gate && (!a.loginButton || clicked) && !(await ready(p, a, a.url))) {
        console.log(id, '已识别登录入口', new URL(p.url()).hostname)
        return
      }
      await sleep(500)
    }
    throw Error('未识别登录入口')
  } catch {
    process.exitCode = 1
    console.log(id, '请检查网络或登录入口')
  } finally {
    await p.close()
  }
}
try {
  const ids = Object.keys(adapters) as Array<keyof typeof adapters>
  for (let i = 0; i < ids.length; i += 5) await Promise.all(ids.slice(i, i + 5).map(probe))
} finally {
  await browser.close()
}
