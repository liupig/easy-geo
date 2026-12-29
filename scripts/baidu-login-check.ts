import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const base = 'http://127.0.0.1:17321'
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
  if (!initial.configured || initial.exchanging || initial.callbackMode !== 'baidu-default') {
    console.log('请使用支持百度默认回调的 Easy GEO，并在平台账号中配置应用。')
    return false
  }
  const start = await api('oauth', { confirm: true, resume: true, desktop: true })
  console.log('请在打开的百度窗口手动登录、选择目录并确认。')
  let lastError = ''
  const deadline = Date.now() + 600000
  while (Date.now() < deadline) {
    const value = await api('oauth')
    if (value.connected) return verify()
    if (value.error && value.error !== lastError) {
      lastError = value.error
      console.log(lastError)
    }
    if (!value.pending || (value.attemptId && start.attemptId !== value.attemptId)) return false
    if (!value.windowOpen && !value.exchanging) return false
    await sleep(1500)
  }
  return false
}

main()
  .then((ok) => {
    if (!ok) process.exitCode = 1
  })
  .catch(() => {
    console.error('未完成验证。请检查 Easy GEO 服务、浏览器和网盘目录权限。')
    process.exitCode = 1
  })
