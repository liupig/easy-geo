import { spawn } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
const url = 'http://127.0.0.1:17321'
async function online() {
  try {
    const r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(1500) })
    return r.ok && (await r.text()).includes('<title>Easy GEO')
  } catch {
    return false
  }
}
function show() {
  spawn('explorer.exe', [url], { windowsHide: true, stdio: 'ignore', detached: true }).unref()
}
if (await online()) {
  show()
} else {
  await import('../build.mjs')
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/main.ts'], {
    stdio: 'inherit',
    windowsHide: true,
  })
  child.on('exit', (code) => {
    process.exitCode = code ?? 1
  })
  for (let i = 0; i < 40 && child.exitCode === null; i++) {
    await sleep(250)
    if (await online()) {
      show()
      break
    }
  }
}
