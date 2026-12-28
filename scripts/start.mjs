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
  const tool =
    process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open'
  console.log('Easy GEO · ' + url)
  if (
    process.env.EASY_GEO_NO_OPEN === '1' ||
    (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY)
  )
    return
  const launcher = spawn(tool, [url], { windowsHide: true, stdio: 'ignore', detached: true })
  launcher.on('error', () => console.warn('请在浏览器中打开 ' + url))
  launcher.unref()
}
if (await online()) {
  show()
} else {
  if (!process.argv.includes('--prebuilt')) await import('../build.mjs')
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
