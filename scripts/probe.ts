import { launch } from '../src/browser.ts'
import { adapters } from '../src/platforms/index.ts'
import { ready, exact, gated, sleep } from '../src/platforms/tools.ts'

// Only visit public entry points. Do not load existing sessions or enter account details.
const browser = await launch()
async function probe(id: keyof typeof adapters) {
  const a = adapters[id]
  if (a.provider === 'articleApi') {
    console.log(id, '通过技术文章 API 连接，请在账号页检测授权')
    return
  }
  if (a.provider === 'buffer') {
    console.log(id, '由 Buffer API 提供，跳过网页登录探测')
    return
  }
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
      const gate = await gated(p, a)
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
  const requested = process.argv.slice(2)
  const ids = Object.keys(adapters).filter((id) => !requested.length || requested.includes(id)) as Array<
    keyof typeof adapters
  >
  if (requested.some((id) => !Object.hasOwn(adapters, id))) throw new Error('未注册的平台')
  for (let i = 0; i < ids.length; i += 5) await Promise.all(ids.slice(i, i + 5).map(probe))
} finally {
  await browser.close()
}
