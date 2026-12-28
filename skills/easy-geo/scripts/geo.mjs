#!/usr/bin/env node
import { readFileSync, writeFileSync, openAsBlob, realpathSync, statSync, existsSync } from 'node:fs'
import { basename, join, dirname, resolve, relative, isAbsolute, sep } from 'node:path'
import { homedir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

const [action, arg, key] = process.argv.slice(2)
const usage =
  'geo.mjs options [kind] [platform] | generate <input.json> [output.json] [platform] | save <json> | platforms [kind|all] [group|all] [region] | channels <platform> | connect <platform> <organization> <channel> [board] | sync <job> <platform> | login <platform> | verify <platform> | upload <file> | import-md <file.md> <draft.json> [article|photo] [root] | check <json> | submit <json> <request-id> | status <job> | wait <job> | recent | retry <job> <platform> | cancel <job> | key | profiles | delivery <id> | reconcile <id> | resolve <id> <json> | documents | document <json> | revisions <id> | revise <id> <json> | revision <id> | suggest <id> <json> | assets | schedules | dispatch-preview <json> | dispatch <json> <request-id> | reschedule <id> <json> | unschedule <id> <json>'
const readJSON = (file) => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
const segment = (value) => {
  if (!value || !/^[a-zA-Z0-9_-]+$/.test(value)) throw Error(usage)
  return value
}
async function request(path, method = 'GET', data, requestKey) {
  const token = readFileSync(join(homedir(), '.easy-geo', 'api-token'), 'utf8').trim()
  const headers = { Authorization: 'Bearer ' + token }
  const upload = data instanceof FormData
  if (data && !upload) headers['Content-Type'] = 'application/json'
  if (requestKey) headers['Idempotency-Key'] = requestKey
  if (path === 'jobs' && method === 'POST') headers['X-Duplicate-Check'] = 'yes'
  const r = await fetch('http://127.0.0.1:17321/api/' + path, {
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
    case 'suggest':
      return request('revisions/' + segment(arg) + '/suggest', 'POST', readJSON(key))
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
    case 'login':
      return request('platforms/' + segment(arg) + '/login', 'POST')
    case 'verify':
      return request('platforms/' + segment(arg) + '/verify', 'POST')
    case 'import-md': {
      const kind = process.argv[5] ?? 'article'
      if (!arg || !key || !['article', 'photo'].includes(kind) || !/\.(md|markdown|mdown)$/i.test(arg))
        throw Error(usage)
      if (existsSync(key)) throw Error('输出文件已存在，请使用新的文件名')
      const sourceFile = realpathSync(arg)
      const root = realpathSync(process.argv[6] ?? dirname(sourceFile))
      const inside = (file) => {
        const part = relative(root, file)
        return part !== '..' && !part.startsWith('..' + sep) && !isAbsolute(part)
      }
      if (!inside(sourceFile) || !statSync(root).isDirectory())
        throw Error('请指定包含这篇稿件及图片的目录')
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
        if (!stat.isFile() || stat.size > 20 * 1024 ** 2)
          throw Error('请检查图片文件和大小「' + name + '」')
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
      writeFileSync(key, JSON.stringify({ kind, platforms: [], tags: [], ...result }, null, 2), {
        flag: 'wx',
        mode: 0o600,
      })
      return {
        file: key,
        kind,
        images: plan.images.length,
        copied: ids.size,
        remote: plan.remote,
        submitted: false,
      }
    }
    case 'upload': {
      const form = new FormData()
      form.append('file', await openAsBlob(arg), basename(arg))
      return request('media', 'POST', form)
    }
    case 'options': {
      const query = new URLSearchParams()
      if (arg) query.set('kind', segment(arg))
      if (key) query.set('platform', segment(key))
      return request('options?' + query)
    }
    case 'generate': {
      const target = process.argv[5]
      const result = await request(
        'ai/generate' + (target ? '?platform=' + segment(target) : ''),
        'POST',
        readJSON(arg),
      )
      if (!key) return result
      writeFileSync(key, JSON.stringify(result.draft, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
      return { file: key, model: result.model, platforms: result.draft.platforms, errors: result.errors }
    }
    case 'save': {
      const d = await request('drafts', 'PUT', readJSON(arg))
      return { saved: d.kind, platforms: d.platforms }
    }
    case 'check':
      return request('check', 'POST', readJSON(arg))
    case 'submit':
      return summary(await request('jobs', 'POST', readJSON(arg), segment(key)))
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
  console.log(JSON.stringify(await run(), null, 2))
} catch (e) {
  console.error(e.cause?.code === 'ECONNREFUSED' ? '请先启动 Easy GEO 本地服务' : e.message)
  process.exitCode = 1
}
