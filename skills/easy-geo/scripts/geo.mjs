#!/usr/bin/env node
import { readFileSync, writeFileSync, openAsBlob, realpathSync, statSync, existsSync } from 'node:fs'
import { basename, join, dirname, resolve, relative, isAbsolute, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'
import { request as httpRequest } from 'node:http'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

const [action, arg, key] = process.argv.slice(2)
const usage =
  'geo.mjs options [kind] [platform] | mcp [media-root] | config [media-root] | save <json> | platforms [kind|all] [group|all] [region] | channels <platform> | connect <platform> <organization> <channel> [board] | connect-article <platform> [repository|site] [branch|user] | sync <job> <platform> | login <platform> | verify <platform> | baidu-status | baidu-list [path] [drive|oauth|open] [page] | baidu-upload <localPath> [folder] [drive|oauth|open] | baidu-download <remotePath> <localDir> [drive|oauth|open] | upload <file> | import-md <file.md> <draft.json> [article|photo] [root] | check <json> | submit <json> <request-id> [snapshot] | status <job> | wait <job> | recent | retry <job> <platform> | cancel <job> | key | profiles | delivery <id> | reconcile <id> | resolve <id> <json> | documents | document <json> | revisions <id> | revise <id> <json> | revision <id> | assets | schedules | dispatch-preview <json> | dispatch <json> <request-id> | reschedule <id> <json> | unschedule <id> <json>'
const readJSON = (file) => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
const segment = (value) => {
  if (!value || !/^[a-zA-Z0-9_-]+$/.test(value)) throw Error(usage)
  return value
}
// A recursive transfer can outlast fetch's response-header timeout. Keep a single
// loopback request open until the service has a final result. Never replay a write.
async function transferRequest(url, headers, data) {
  const response = await new Promise((resolve, reject) => {
    const req = httpRequest(url, { method: 'POST', headers, agent: false }, resolve)
    req.on('error', reject)
    req.end(JSON.stringify(data))
  })
  let body = ''
  response.setEncoding('utf8')
  for await (const chunk of response) body += chunk
  const value = JSON.parse(body)
  if (response.statusCode !== 200) throw Error(value.error || String(response.statusCode))
  return value
}
async function request(path, method = 'GET', data, requestKey, snapshot) {
  const tokenFile = join(homedir(), '.easy-geo', 'api-token')
  if (!existsSync(tokenFile)) throw Error('请先启动 Easy GEO 本机服务')
  const token = readFileSync(tokenFile, 'utf8').trim()
  const headers = { Authorization: 'Bearer ' + token }
  const upload = data instanceof FormData
  if (data && !upload) headers['Content-Type'] = 'application/json'
  if (requestKey) headers['Idempotency-Key'] = requestKey
  if (path === 'jobs' && method === 'POST') headers['X-Duplicate-Check'] = 'yes'
  if (snapshot !== undefined) headers['X-Checked-Draft'] = snapshot
  const url = 'http://127.0.0.1:17321/api/' + path
  if (path.startsWith('baidu/local/')) return transferRequest(url, headers, data)
  const r = await fetch(url, {
    method,
    headers,
    body: upload ? data : JSON.stringify(data),
    redirect: 'error',
  })
  const value = await r.json()
  if (!r.ok) throw Error(value.error || String(r.status))
  return value
}
function summary(job) {
  return {
    id: job.id,
    created: job.created,
    kind: job.draft.kind,
    platforms: job.draft.platforms,
    deliveries: job.deliveries,
  }
}
async function importMarkdown(arg, kind, baseDir) {
  const sourceFile = realpathSync(arg)
  const root = realpathSync(baseDir ?? dirname(sourceFile))
  const inside = (file) => {
    const part = relative(root, file)
    return part !== '..' && !part.startsWith('..' + sep) && !isAbsolute(part)
  }
  if (!inside(sourceFile) || !statSync(root).isDirectory()) throw Error('请指定包含这篇稿件及图片的目录')
  if (statSync(sourceFile).size > 500000) throw Error('Markdown 文件过大，请分篇导入')
  const source = readFileSync(sourceFile, 'utf8')
  const plan = await request('markdown', 'POST', { kind, source })
  const files = plan.paths.map((name) => {
    if (
      !/\.(?:png|jpe?g|webp|gif|avif)$/i.test(name) ||
      /^(?:[\\/]{2}|[a-z][a-z\d+.-]*:(?![\\/]))/i.test(name)
    )
      throw Error('无效的本地图片引用')
    const file = resolve(dirname(sourceFile), name)
    if (!inside(file)) throw Error('图片不在导入目录内，请指定包含稿件和配图的上级目录')
    if (!existsSync(file)) throw Error('未找到插图「' + name + '」')
    const canonical = realpathSync(file)
    if (!inside(canonical)) throw Error('插图链接指向导入目录以外的位置')
    const stat = statSync(canonical)
    if (!stat.isFile() || stat.size > 20 * 1024 ** 2) throw Error('请检查图片文件和大小「' + name + '」')
    return canonical
  })
  const ids = new Map()
  for (const file of files) {
    if (ids.has(file)) continue
    const form = new FormData()
    form.append('file', await openAsBlob(file), basename(file))
    const item = await request('markdown/image', 'POST', form)
    ids.set(file, item.id)
  }
  const result = await request('markdown', 'POST', {
    kind,
    source,
    ids: files.map((file) => ids.get(file)),
  })
  if (!result.title) result.title = basename(arg).replace(/\.[^.]+$/, '')

  return {
    draft: { kind, platforms: [], tags: [], ...result },
    kind,
    images: plan.images.length,
    copied: ids.size,
    remote: plan.remote,
    submitted: false,
  }
}
async function upload(file) {
  const form = new FormData()
  form.append('file', await openAsBlob(file), basename(file))
  return request('media', 'POST', form)
}
async function baidu(
  action,
  { target = 'drive', grantId, path = '', page, folder, localPath, remotePath, localDir } = {},
) {
  if (!['drive', 'oauth', 'open'].includes(target)) throw Error('请选择 drive、oauth 或 open')
  switch (action) {
    case 'status': {
      const [drive, auth] = await Promise.all([request('baidu'), request('baidu/oauth')])
      return {
        drive: drive.connected,
        open: drive.open,
        oauth: auth.connected,
        paths: auth.paths ?? [],
        grantId: auth.id,
      }
    }
    case 'list': {
      if (typeof path !== 'string') throw Error('请指定网盘目录')
      const relative = path.replace(/^[/]/, '')
      return request('baidu/list', 'POST', {
        source: target,
        grantId,
        page,
        path: target === 'drive' || !relative ? relative : '/' + relative,
      })
    }
    case 'upload':
      return request('baidu/local/upload', 'POST', { target, grantId, localPath, folder, confirm: true })
    case 'download':
      return request('baidu/local/download', 'POST', {
        target,
        grantId,
        remotePath,
        localDir,
        confirm: true,
      })
    default:
      throw Error(usage)
  }
}
async function run() {
  switch (action) {
    case 'profiles':
      return request('accounts')
    case 'delivery':
      return request('deliveries/' + segment(arg))
    case 'reconcile':
      return request('deliveries/' + segment(arg) + '/reconcile', 'POST')
    case 'resolve':
      return request('deliveries/' + segment(arg) + '/resolve', 'POST', readJSON(key))
    case 'documents':
    case 'assets':
    case 'schedules':
    case 'topics':
      return request(action)
    case 'document':
      return request('documents', 'POST', readJSON(arg))
    case 'revisions':
      return request('documents/' + segment(arg) + '/revisions')
    case 'revise':
      return request('documents/' + segment(arg) + '/revisions', 'POST', readJSON(key))
    case 'revision':
      return request('revisions/' + segment(arg))
    case 'dispatch-preview':
      return request('dispatches/preview', 'POST', readJSON(arg))
    case 'dispatch':
      return request('dispatches', 'POST', readJSON(arg), segment(key))
    case 'reschedule':
      return request('schedules/' + segment(arg), 'PATCH', readJSON(key))
    case 'unschedule':
      return request('schedules/' + segment(arg) + '/cancel', 'POST', readJSON(key))
    case 'channels':
    case 'connect': {
      const token = process.env.EASY_GEO_BUFFER_TOKEN?.trim()
      if (!token) throw Error('请在工作台连接 Buffer，或在本机为命令行配置 EASY_GEO_BUFFER_TOKEN')
      const platform = 'platforms/' + segment(arg)
      if (action === 'channels') return request(platform + '/channels', 'POST', { token })
      const channelId = process.argv[5]
      if (!key || !channelId) throw Error('connect <平台ID> <组织ID> <渠道ID> [画板ID]')
      const result = await request(platform + '/login', 'POST', {
        token,
        organizationId: key,
        channelId,
        board: process.argv[6],
      })
      return result.accounts.find((a) => a.id === arg)
    }
    case 'sync':
      return summary(await request('jobs/' + segment(arg) + '/sync/' + segment(key), 'POST'))
    case 'key':
      return { key: randomUUID() }
    case 'platforms': {
      const query = new URLSearchParams()
      if (arg && arg !== 'all') query.set('kind', segment(arg))
      if (key && key !== 'all') query.set('group', segment(key))
      if (process.argv[5]) query.set('region', segment(process.argv[5]))
      return request('platforms?' + query)
    }
    case 'connect-article': {
      if (!['devto', 'github', 'wordpress', 'qiita'].includes(arg))
        throw Error('请选择 devto、github、wordpress 或 qiita')
      const config =
        arg === 'github'
          ? {
              target: key,
              branch: process.argv[5],
              ...(process.env.EASY_GEO_GITHUB_TOKEN
                ? { token: process.env.EASY_GEO_GITHUB_TOKEN }
                : { cli: true }),
            }
          : arg === 'wordpress'
            ? { target: key, user: process.argv[5], token: process.env.EASY_GEO_WORDPRESS_APP_PASSWORD }
            : { token: process.env[arg === 'devto' ? 'EASY_GEO_DEVTO_KEY' : 'EASY_GEO_QIITA_TOKEN'] }
      if (!config.cli && !config.token) throw Error('请在本机工作台连接，或先设置对应授权环境变量')
      const { accounts } = await request('platforms/' + segment(arg) + '/login', 'POST', config)
      return accounts.find((a) => a.id === arg)
    }
    case 'login':
      return request('platforms/' + segment(arg) + '/login', 'POST')
    case 'verify':
      return request('platforms/' + segment(arg) + '/verify', 'POST')
    case 'import-md': {
      const kind = process.argv[5] ?? 'article'
      if (!arg || !key || !['article', 'photo'].includes(kind) || !/\.(md|markdown|mdown)$/i.test(arg))
        throw Error(usage)
      if (existsSync(key)) throw Error('输出文件已存在，请使用新的文件名')
      const { draft, ...info } = await importMarkdown(arg, kind, process.argv[6])
      writeFileSync(key, JSON.stringify(draft, null, 2), { flag: 'wx', mode: 0o600 })
      return { file: key, ...info }
    }
    case 'config':
      return {
        mcpServers: {
          'easy-geo': {
            command: process.execPath,
            args: [fileURLToPath(import.meta.url), 'mcp', resolve(arg || '.')],
          },
        },
      }
    case 'baidu-status':
      return baidu('status')
    case 'baidu-list':
      return baidu('list', {
        path: arg,
        target: key,
        page: process.argv[5] ? Number(process.argv[5]) : 1,
      })
    case 'baidu-upload':
      if (!arg) throw Error(usage)
      return baidu('upload', { localPath: resolve(arg), folder: key, target: process.argv[5] })
    case 'baidu-download':
      if (!arg || !key) throw Error(usage)
      return baidu('download', { remotePath: arg, localDir: resolve(key), target: process.argv[5] })
    case 'upload':
      return upload(arg)
    case 'options': {
      const query = new URLSearchParams()
      if (arg) query.set('kind', segment(arg))
      if (key) query.set('platform', segment(key))
      return request('options?' + query)
    }
    case 'save': {
      const d = await request('drafts', 'PUT', readJSON(arg))
      return { saved: d.kind, platforms: d.platforms }
    }
    case 'check':
      return request('check', 'POST', readJSON(arg))
    case 'submit':
      return summary(await request('jobs', 'POST', readJSON(arg), segment(key), process.argv[5]))
    case 'status':
      return summary(await request('jobs/' + segment(arg)))
    case 'recent':
      return (await request('jobs?limit=10')).map(summary)
    case 'retry':
      return summary(await request('jobs/' + segment(arg) + '/retry/' + segment(key), 'POST'))
    case 'cancel':
      return summary(await request('jobs/' + segment(arg) + '/cancel', 'POST'))
    case 'wait': {
      for (let i = 0; i < 120; i++) {
        const job = await request('jobs/' + segment(arg))
        if (
          job.deliveries.some((x) => x.state === 'verifying') ||
          !job.deliveries.some((x) => ['queued', 'preparing', 'submitting'].includes(x.state)) ||
          i === 119
        )
          return summary(job)
        await sleep(2000)
      }
      break
    }
    default:
      throw Error(usage)
  }
}
try {
  if (action === 'mcp') {
    const { serve } = await import('./mcp.mjs')
    await serve({ request, summary, upload, importMarkdown, baidu, root: resolve(arg || '.') })
  } else console.log(JSON.stringify(await run(), null, 2))
} catch (e) {
  console.error((e.cause?.code ?? e.code) === 'ECONNREFUSED' ? '请先启动 Easy GEO 本地服务' : e.message)
  process.exitCode = 1
}
