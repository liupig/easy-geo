import { spawn } from 'node:child_process'
import { join } from 'node:path'

// Pass data over stdin only. DPAPI binds saved sessions to the current Windows account.
export function seal(value: string, decrypt = false): Promise<string> {
  if (process.platform !== 'win32') throw Error('Windows DPAPI required')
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
