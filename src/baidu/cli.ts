import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { Problem } from '../workspace/errors.ts'

export type Invoke = (args: string[]) => Promise<unknown>

// Some endpoints return 64-bit file IDs as numeric literals. Preserve the original
// digits so a rounded JavaScript number can never select a different file.
export function parseDriveJson(text: string) {
  return JSON.parse(text, (key, value, context?: { source?: string }) =>
    (key === 'fs_id' || key === 'fsid') && typeof value === 'number'
      ? (context?.source ?? value)
      : value,
  )
}

function executable() {
  const explicit = process.env.EASY_GEO_BDPAN
  if (explicit && isAbsolute(explicit)) return explicit
  const name = process.platform === 'win32' ? 'bdpan.exe' : 'bdpan'
  const candidates = [
    fileURLToPath(new URL('../../.local/baidu/' + name, import.meta.url)),
    join(homedir(), '.local', 'bin', name),
  ]
  return candidates.find(existsSync) ?? name
}

// Use a dedicated credential file. Never forward raw stdout, stderr or command errors
// to the workbench: they can include an OAuth URL, extraction code or local paths.
export function cli(dir: string): Invoke {
  return async (args) => {
    let stdout: string,
      failed = false
    try {
      const result = await promisify(execFile)(
        executable(),
        [
          ...args,
          '--config-path',
          join(dir, 'bdpan.json'),
          '--auth-flow',
          'cli',
          '--skill-name',
          'baidu-drive',
          '--skill-version',
          '1.7.8',
          '--agentname',
          'EasyGEO',
          '--json',
          '--no-check-update',
        ],
        {
          windowsHide: true,
          encoding: 'utf8',
          maxBuffer: 4 * 1024 ** 2,
          timeout: ['download', 'upload'].includes(args[0]) ? 4 * 3600000 : 60000,
        },
      )
      stdout = result.stdout
    } catch (error) {
      const e = error as { code?: string; stdout?: string }
      if (e.code === 'ENOENT')
        throw new Problem('找不到百度网盘工具，请安装 bdpan 3.9.0 或更新版本', 503)
      stdout = e.stdout ?? ''
      failed = true
    }
    if (!failed && args[0] === 'logout') return {}
    let value
    try {
      value = parseDriveJson(stdout)
    } catch {
      throw new Problem('百度网盘未返回有效结果，请检查连接和 bdpan 版本。写入前请先核实网盘记录。', 502)
    }
    if (value?.code === 2) {
      if (value.data?.status === 'upgrade_required')
        throw new Problem('当前版本无法完成百度授权，请检查 bdpan 版本', 503)
      if (args[0] === 'login' && value.data?.status === 'authorization_required') return value
      throw new Problem('请先在百度网盘面板完成授权，再重新操作', 409)
    }
    if (failed || (value?.code !== undefined && value.code !== 0)) {
      if (args[0] === 'transfer' && args[1] === 'list')
        throw new Problem('分享读取失败，请检查链接、提取码和有效期', 422)
      if (args[0] === 'upload' || args[0] === 'transfer')
        throw new Problem('无法确认网盘写入结果，请先在百度网盘核实，避免重复提交', 502)
      throw new Problem('百度网盘操作失败，请检查授权、文件权限和网络', 502)
    }
    return value
  }
}
