import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
const run = (exe, args) => execFileSync(exe, args, { stdio: 'inherit', windowsHide: true })
run(process.execPath, [process.env.npm_execpath, 'run', 'build'])
mkdirSync('dist', { recursive: true })
const archive = join('dist', 'easy-geo-desktop.tar.gz')
// Ship source only. npm ci resolves sharp and esbuild for the target OS and CPU.
run('tar', [
  '-czf',
  archive,
  'LICENSE',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'build.mjs',
  'src',
  'web',
  'start.cmd',
  'start.sh',
  'scripts/start.mjs',
  'scripts/setup-bdpan.ps1',
  'scripts/doctor.ts',
  'docs/desktop.md',
  'skills/easy-geo/SKILL.md',
  'skills/easy-geo/LICENSE.txt',
  'skills/easy-geo/agents/openai.yaml',
  'skills/easy-geo/scripts/geo.mjs',
  'skills/easy-geo/scripts/mcp.mjs',
])
console.log(archive)
