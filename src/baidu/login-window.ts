import type { Browser } from 'playwright-core'
import { launch } from '../browser.ts'
import { Problem } from '../workspace/errors.ts'
import { baiduConsentMessage, baiduReturn } from './consent.ts'

// The user completes all login and consent steps. Only the final Baidu return
// and numeric consent errors are observed. No browser profile is persisted.
export async function directoryWindow(
  url: string,
  signal: AbortSignal,
  notice: (message: string) => void,
  start: () => Promise<Browser> = () => launch(false),
): Promise<string> {
  const browser = await start()
  try {
    signal.throwIfAborted()
    const page = await browser.newPage({ viewport: null })
    return await new Promise<string>((resolve, reject) => {
      const stop = () => reject(new Problem('授权窗口已关闭，可点击「继续百度授权」重新打开。'))
      if (signal.aborted) return stop()
      signal.addEventListener('abort', stop, { once: true })
      page.once('close', stop)
      browser.once('disconnected', stop)
      page.on('framenavigated', (frame) => {
        if (frame !== page.mainFrame()) return
        const address = frame.url()
        if (baiduReturn(address)) resolve(address)
        else if (new URL(address).searchParams.has('code'))
          notice('无法验证百度返回的登录标识或默认地址。请从工作台重新发起授权。')
      })
      page.on('response', async (response) => {
        const u = new URL(response.url())
        if (
          u.origin + u.pathname !== 'https://pan.baidu.com/xpan/oauth/authorize' ||
          response.request().method() !== 'POST'
        )
          return
        const result = await response.json().catch(() => null)
        if (result?.errno !== 0) notice(baiduConsentMessage(result?.errno))
      })
      page
        .goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
        .catch(() => reject(new Problem('未能打开百度授权页，请检查网络后重试。')))
    })
  } finally {
    await browser.close().catch(() => {})
  }
}
