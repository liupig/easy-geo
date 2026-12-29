// Produce a self-contained x64 build from a clean staging directory. Never package a user profile.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const [output, license] = process.argv.slice(2)
if (!output || !license || !process.env.npm_execpath)
  throw Error('npm run release:win -- <输出目录> <Node 22.19.0 LICENSE 文件>')
if (process.platform !== 'win32' || process.arch !== 'x64' || process.version !== 'v22.19.0')
  throw Error('当前交付配置只支持 Node 22.19.0 Windows x64')
const sum = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
if (sum(license) !== 'e991d81497a85bb24fc6bffae0a3637a6accd6c6bc5ce1f2c5698bd555cf9d49')
  throw Error('请检查 Node 许可证版本')
if (sum(process.execPath) !== '995a3fb3cefad590cd3f4b321532a4b9582fb9c6575320ed2e3e894caac3e362')
  throw Error('运行时与验收版本不一致')
const folder = resolve(output)
mkdirSync(folder, { recursive: true })
const base = mkdtempSync(join(folder, 'Easy-GEO-Win64-'))
const stage = join(base, 'Easy-GEO')
const child = (file, args, cwd) => execFileSync(file, args, { cwd, stdio: 'inherit', windowsHide: true })
child(process.execPath, [process.env.npm_execpath, 'run', 'build'], root)
mkdirSync(stage)
function copy(file) {
  const src = join(root, file),
    dest = join(stage, file)
  mkdirSync(dirname(dest), { recursive: true })
  copyFileSync(src, dest)
}
for (const file of [
  'LICENSE',
  'package.json',
  'package-lock.json',
  'scripts/start.mjs',
  'scripts/setup-bdpan.ps1',
  'scripts/check-publisher.ts',
  'docs/desktop.md',
  'docs/publish-requirements.md',
  'skills/easy-geo/SKILL.md',
  'skills/easy-geo/LICENSE.txt',
  'skills/easy-geo/scripts/geo.mjs',
  'skills/easy-geo/scripts/mcp.mjs',
  'skills/easy-geo/agents/openai.yaml',
  'examples/overseas-post.json',
  'examples/media-article.json',
  'examples/post.json',
  'dist/index.html',
  'dist/app.css',
  'dist/app.js',
  'dist/logo.svg',
])
  copy(file)
for (const dir of ['src', 'web/icons']) {
  for (const file of readdirSync(join(root, dir), { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue
    if (!(dir === 'src' ? /\.ts$/ : /\.(png|svg|ico|webp|jpg)$/i).test(file.name))
      throw Error('非预期文件 ' + file.name)
    const src = join(file.parentPath, file.name)
    const dest = join(stage, dir === 'src' ? 'src' : 'dist/icons', relative(join(root, dir), src))
    mkdirSync(dirname(dest), { recursive: true })
    copyFileSync(src, dest)
  }
}
copyFileSync(process.execPath, join(stage, 'node.exe'))
copyFileSync(license, join(stage, 'NODE-LICENSE.txt'))
writeFileSync(
  join(stage, '使用说明.txt'),
  [
    'Easy GEO · 多平台发布',
    '完整解压后双击 start.cmd，打开 http://127.0.0.1:17321/ 。使用期间请保持命令行窗口运行。',
    '程序会沿用当前 Windows 用户下 .easy-geo 目录的账号、素材、草稿、发布记录和排期。',
    '首次使用请先在平台账号页连接对应账号，选择成品文件并核对目标平台，再确认提交。',
    '在工作台左下角打开“外部工具接入”，复制 MCP 配置或查看 Skill 安装路径。',
    '投稿依赖 Chrome 或 Edge，部分视频处理还需 FFmpeg 与 FFprobe。公众号仅保存平台草稿。',
    '双击 SelfCheck.cmd 可在临时目录中检查应用，不连接平台账号，不触发排期或投稿。',
    '使用说明见 docs/desktop.md 和 docs/publish-requirements.md。',
    '',
  ].join('\r\n'),
  'utf8',
)
child(
  process.execPath,
  [
    process.env.npm_execpath,
    'ci',
    '--offline',
    '--omit=dev',
    '--ignore-scripts',
    '--no-fund',
    '--no-audit',
  ],
  stage,
)
for (const [name, command] of [
  ['start', 'scripts/start.mjs --prebuilt'],
  ['SelfCheck', '--import tsx scripts/check-publisher.ts'],
]) {
  writeFileSync(
    join(stage, name + '.cmd'),
    [
      '@echo off',
      'setlocal',
      'cd /d "%~dp0"',
      'chcp 65001 >nul',
      '".\\node.exe" ' + command,
      'if errorlevel 1 (',
      '  echo Please check the message above.',
      '  pause',
      '  exit /b 1',
      ')',
      ...(name === 'SelfCheck' ? ['pause'] : []),
      '',
    ].join('\r\n'),
  )
}
child(join(stage, 'node.exe'), ['--import', 'tsx', 'scripts/check-publisher.ts'], stage)
const contents = readdirSync(stage, { recursive: true, withFileTypes: true })
const manifest = []
for (const entry of contents) {
  const path = join(entry.parentPath, entry.name)
  const key = relative(stage, path).replaceAll('\\', '/')
  if (
    entry.isSymbolicLink() ||
    /(^|\/)(api-token|\.env.*|\.npmrc|\.git|\.local|.*\.sqlite.*|.*\.db|.*\.log|platform-checks\.json)$/i.test(
      key,
    )
  )
    throw Error('拒绝打包 ' + key)
  if (entry.isFile()) manifest.push(sum(path) + '  ' + key)
}
writeFileSync(join(stage, 'SHA256SUMS.txt'), manifest.sort().join('\n') + '\n')
const archive = join(folder, basename(base) + '.zip')
if (existsSync(archive)) throw Error('同名交付包已存在')
child('tar.exe', ['-a', '-c', '-f', archive, '-C', base, 'Easy-GEO'], base)
writeFileSync(archive + '.sha256', sum(archive) + '  ' + basename(archive) + '\n')
console.log(archive)
