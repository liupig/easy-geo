import { spawnSync } from 'node:child_process'
import { installed } from '../src/desktop.ts'
import { launch } from '../src/browser.ts'
import { seal } from '../src/session.ts'
import { randomUUID } from 'node:crypto'
const check = (ready: boolean, name: string, hint: string) => {
  console.log(ready ? '通过' : '待处理', name, ready ? '' : hint)
  if (!ready) process.exitCode = 1
}
console.log('Easy GEO · ' + process.platform + ' / ' + process.arch + ' · Node ' + process.versions.node)
const [major, minor] = process.versions.node.split('.').map(Number)
check(major > 22 || (major === 22 && minor >= 15), 'Node.js', '需要 22.15+')
check(
  !!(installed('chrome') || installed('msedge')),
  '桌面浏览器',
  '安装 Chrome 或 Edge，或配置 EASY_GEO_CHROME',
)
check(
  process.platform !== 'linux' || !!(process.env.DISPLAY || process.env.WAYLAND_DISPLAY),
  '桌面会话',
  'Linux 官网登录需图形桌面，后台服务仍可启动',
)
for (const app of ['ffprobe', 'ffmpeg'])
  check(
    spawnSync(app, ['-version'], { windowsHide: true, timeout: 5000, stdio: 'ignore' }).status === 0,
    app,
    '请安装 FFmpeg 并配置 PATH',
  )
try {
  const value = randomUUID(),
    cipher = await seal(value)
  check(cipher !== value && (await seal(cipher, true)) === value, '本机凭据加密', '检查当前用户权限')
} catch {
  check(false, '本机凭据加密', '检查当前用户权限')
}
try {
  const b = await launch(true)
  try {
    const p = await b.newPage()
    await p.setContent('<b>ok</b>')
    check((await p.locator('b').innerText()) === 'ok', '后台浏览器', '请检查浏览器版本')
  } finally {
    await b.close()
  }
} catch {
  check(false, '后台浏览器', '请检查浏览器及系统依赖')
}
