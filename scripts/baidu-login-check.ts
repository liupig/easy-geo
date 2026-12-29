import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { launch } from '../src/browser.ts'
import { baiduConsentMessage, checkCallback } from '../src/baidu/consent.ts'

const base = 'http://127.0.0.1:17321'
const callback = base + '/baidu/oauth/callback'
const token = readFileSync(join(homedir(), '.easy-geo', 'api-token'), 'utf8').trim()
async function api(path: string, input?: object) {
  const response = await fetch(base + '/api/baidu/' + path, {
    method: input ? 'POST' : 'GET',
    redirect: 'error',
    headers: { authorization: 'Bearer ' + token, ...(input && { 'content-type': 'application/json' }) },
    body: input && JSON.stringify(input),
    signal: AbortSignal.timeout(30000),
  })
  if (!response.ok) throw Error('HTTP ' + response.status)
  return response.json()
}

async function verify() {
  const grant = await api('oauth')
  if (!grant.connected || !grant.saved || !grant.paths?.length) return false
  const path = grant.paths.find((p: string) => !p.startsWith('/apps/')) ?? grant.paths[0]
  const files = await api('list', { source: 'oauth', path, grantId: grant.id })
  if (files.virtual || !Array.isArray(files.items)) return false
  console.log('验证通过。已保存授权，并从百度读取了实际目录。')
  return true
}

async function main() {
  const initial = await api('oauth')
  if (initial.connected) return verify()
  if (!initial.configured || initial.exchanging || initial.redirect !== callback) {
    console.log('请在 Easy GEO 平台账号中检查应用配置和当前授权进度。')
    return false
  }
  const start = await api('oauth', { confirm: true, resume: true })
  const url = new URL(start.url)
  const state = url.searchParams.get('state')
  if (
    url.origin + url.pathname !== 'https://pan.baidu.com/union/oauth/authorize' ||
    url.username ||
    url.password ||
    !state ||
    url.searchParams.get('show_dir') !== '1' ||
    url.searchParams.get('redirect_uri') !== callback
  )
    throw Error()

  // The user signs in and chooses the scope. Do not operate the form, save the browser
  // profile or log request URLs, file names, server text or credential values.
  const browser = await launch(false)
  try {
    const page = await browser.newPage({ viewport: null })
    let stage = '等待用户在百度页面确认'
    const report = (message: string) => {
      stage = message
      console.log(message)
    }
    page.on('response', async (response) => {
      const u = new URL(response.url())
      if (u.origin + u.pathname === callback) {
        report('本机回调 HTTP ' + response.status() + '。' + checkCallback(u, state))
      } else if (
        u.origin + u.pathname === 'https://pan.baidu.com/xpan/oauth/authorize' &&
        response.request().method() === 'POST'
      ) {
        const result = await response.json().catch(() => null)
        report(baiduConsentMessage(result?.errno))
      }
    })
    page.on('requestfailed', (request) => {
      const u = new URL(request.url())
      if (u.origin + u.pathname === callback) report('浏览器无法到达本机回调地址。')
      if (u.origin + u.pathname === 'https://pan.baidu.com/xpan/oauth/authorize')
        report('浏览器未能完成百度授权请求。')
    })
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 30000 })
    console.log('请在新打开的百度页面手动登录、选目录并确认。关闭此窗口即可停止诊断。')
    const deadline = Date.now() + 10 * 60000
    while (Date.now() < deadline) {
      const value = await api('oauth')
      if (value.connected) return verify()
      if (
        !value.pending ||
        (start.attemptId && value.attemptId && start.attemptId !== value.attemptId)
      ) {
        console.log('本次请求已结束或更换。请在工作台检查状态。')
        return false
      }
      if (page.isClosed()) break
      await sleep(1500)
    }
    console.log('诊断结束。最后状态为' + stage)
    return false
  } finally {
    await browser.close()
  }
}

main()
  .then((ok) => {
    if (!ok) process.exitCode = 1
  })
  .catch(() => {
    console.error('未完成验证。请检查 Easy GEO 服务、浏览器和网盘目录权限。')
    process.exitCode = 1
  })
