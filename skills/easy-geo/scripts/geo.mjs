#!/usr/bin/env node
import { readFileSync, writeFileSync, openAsBlob } from 'node:fs'
import { basename, join } from 'node:path'
import { homedir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

const [action, arg, key] = process.argv.slice(2)
const usage =
  'geo.mjs options [kind] [platform] | generate <input.json> [output.json] [platform] | save <json> | platforms | login <platform> | verify <platform> | upload <file> | check <json> | submit <json> <request-id> | status <job> | wait <job> | recent | retry <job> <platform> | cancel <job> | key'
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
    case 'key':
      return { key: randomUUID() }
    case 'platforms':
      return request('platforms')
    case 'login':
      return request('platforms/' + segment(arg) + '/login', 'POST')
    case 'verify':
      return request('platforms/' + segment(arg) + '/verify', 'POST')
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
