import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import {
  constants,
  mkdirSync,
  openSync,
  fstatSync,
  closeSync,
  writeFileSync,
  readFileSync,
  lstatSync,
} from 'node:fs'

// The database and key have different backup lifetimes. Do not export this file with a workspace.
export function portableSeal(value: string, decrypt: boolean, dir: string) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const safe = (stat: NonNullable<ReturnType<typeof lstatSync>>) => {
    if (process.getuid && (stat.uid !== process.getuid() || Number(stat.mode) & 0o077))
      throw Error('登录密钥目录或文件权限过宽')
  }
  const root = lstatSync(dir)
  safe(root)
  if (!root.isDirectory()) throw Error('密钥目录无效')
  const path = join(dir, 'sessions-v1.key')
  if (!decrypt) {
    try {
      writeFileSync(path, randomBytes(32), { flag: 'wx', mode: 0o600 })
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
    }
  }
  const fd = openSync(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0),
  )
  let key: Buffer
  try {
    const st = fstatSync(fd)
    safe(st)
    if (!st.isFile() || st.nlink !== 1 || st.size !== 32) throw Error('密钥文件无效')
    key = readFileSync(fd)
  } finally {
    closeSync(fd)
  }
  if (!decrypt) {
    const iv = randomBytes(12)
    const c = createCipheriv('aes-256-gcm', key, iv)
    const ciphertext = Buffer.concat([c.update(value, 'utf8'), c.final()])
    return 'geo1.' + Buffer.concat([iv, c.getAuthTag(), ciphertext]).toString('base64')
  }
  if (!value.startsWith('geo1.')) throw Error('无法在本机解密，请重新连接账号')
  const input = Buffer.from(value.slice(5), 'base64')
  if (input.length < 28) throw Error('授权数据不完整')
  const c = createDecipheriv('aes-256-gcm', key, input.subarray(0, 12))
  c.setAuthTag(input.subarray(12, 28))
  return Buffer.concat([c.update(input.subarray(28)), c.final()]).toString('utf8')
}

// Pass data over stdin only. DPAPI binds saved sessions to the current Windows account.
export async function seal(value: string, decrypt = false): Promise<string> {
  if (process.platform !== 'win32')
    return portableSeal(value, decrypt, join(homedir(), '.easy-geo-keys'))
  const program = `
    $ErrorActionPreference='Stop'
    Add-Type -AssemblyName System.Security
    $bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd())
    $out=[Security.Cryptography.ProtectedData]::${decrypt ? 'Unprotect' : 'Protect'}($bytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
    [Console]::Out.Write([Convert]::ToBase64String($out))`
  return new Promise((resolve, reject) => {
    const child = spawn(
      join(process.env.SystemRoot || 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', program],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] },
    )
    let result = ''
    child.stdout.on('data', (part) => (result += part))
    child.on('error', reject)
    child.stdin.on('error', reject)
    child.on('close', (code) => {
      if (code !== 0 || !result) return reject(Error('Windows session protection failed'))
      resolve(decrypt ? Buffer.from(result, 'base64').toString('utf8') : result)
    })
    child.stdin.end(decrypt ? value : Buffer.from(value).toString('base64'))
  })
}
