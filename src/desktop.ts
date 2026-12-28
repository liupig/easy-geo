import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'

export type Product = 'chrome' | 'msedge'
export function browserPaths(product: Product, platform: NodeJS.Platform = process.platform) {
  const chrome = product === 'chrome'
  const override = process.env[chrome ? 'EASY_GEO_CHROME' : 'EASY_GEO_EDGE']
  const paths = override && isAbsolute(override) ? [override] : []
  if (platform === 'darwin') {
    const file = chrome
      ? 'Google Chrome.app/Contents/MacOS/Google Chrome'
      : 'Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
    paths.push(join('/Applications', file), join(homedir(), 'Applications', file))
  } else if (platform === 'linux') {
    paths.push(
      ...(chrome
        ? [
            '/opt/google/chrome/chrome',
            '/usr/bin/google-chrome-stable',
            '/usr/bin/google-chrome',
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser',
          ]
        : ['/opt/microsoft/msedge/msedge', '/usr/bin/microsoft-edge-stable', '/usr/bin/microsoft-edge']),
    )
  } else if (platform === 'win32') {
    const file = chrome
      ? 'Google/Chrome/Application/chrome.exe'
      : 'Microsoft/Edge/Application/msedge.exe'
    for (const dir of [
      process.env.ProgramFiles,
      process.env['ProgramFiles(x86)'],
      process.env.LOCALAPPDATA,
    ])
      if (dir && isAbsolute(dir)) paths.push(join(dir, file))
  }
  return paths
}
export const installed = (product: Product) => browserPaths(product).find(existsSync)
export function checkDisplay() {
  if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY)
    throw Error('此操作需要图形桌面。请在已登录的 Linux 桌面中启动服务。')
}
