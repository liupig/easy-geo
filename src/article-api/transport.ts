import { spawn } from 'node:child_process'
import { resolve4 } from 'node:dns/promises'
import { request } from 'node:https'
import { publicAddress } from '../workspace/remote-image.ts'
import { StepError } from '../platforms/tools.ts'

export type Request = {
  url: string
  method: 'GET' | 'POST' | 'PUT'
  headers: Record<string, string>
  body?: string
  cli?: boolean
  wordpress?: boolean
}
export type Reply = { status: number; data: Record<string, unknown> }
const limit = 4 * 1024 * 1024
function decode(status: number, text: string): Reply {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    data = null
  }
  return {
    status,
    data:
      data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {},
  }
}
const unavailable = () =>
  new StepError('连接文章 API 失败或响应异常，请检查网络和授权。已发送时请先核实平台记录。')

// The CLI keeps its own credentials. No token is read, copied or passed on argv.
async function gitHubCLI(r: Request) {
  const url = new URL(r.url)
  if (url.origin !== 'https://api.github.com') throw unavailable()
  const args = [
    'api',
    '--hostname',
    'github.com',
    '--include',
    '--method',
    r.method,
    url.pathname + url.search,
  ]
  if (r.body) args.push('--input', '-')
  return new Promise<Reply>((ok, fail) => {
    const child = spawn('gh', args, {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
      timeout: 30000,
    })
    const chunks: Buffer[] = []
    let size = 0
    child.stdout.on('data', (b: Buffer) => {
      size += b.length
      if (size <= limit) chunks.push(b)
      else child.kill()
    })
    child.stdin.on('error', () => {})
    child.on('error', () =>
      fail(new StepError('请安装 GitHub CLI 并执行 gh auth login，或使用受限令牌')),
    )
    child.on('close', () => {
      const raw = Buffer.concat(chunks).toString()
      const status = Number(/^HTTP\/\S+\s+(\d{3})/i.exec(raw)?.[1])
      if (!status || size > limit)
        return fail(new StepError('GitHub CLI 没有返回有效响应，请核对当前登录身份和网络'))
      ok(decode(status, raw.replace(/^[\s\S]*?\r?\n\r?\n/, '')))
    })
    child.stdin.end(r.body)
  })
}

// Custom WordPress sites are pinned to a verified public address, with TLS
// validated against the original name. Never send authorization through redirects.
async function wordpress(r: Request) {
  const url = new URL(r.url)
  const signal = AbortSignal.timeout(30000)
  const ips = await Promise.race([
    resolve4(url.hostname).catch(() => [] as string[]),
    new Promise<string[]>((ok) => signal.addEventListener('abort', () => ok([]), { once: true })),
  ])
  if (!ips.length || !ips.every(publicAddress))
    throw new StepError('WordPress 站点必须解析到公网 IPv4 地址')
  return new Promise<Reply>((ok, fail) => {
    const req = request(
      url,
      {
        signal,
        agent: false,
        family: 4,
        lookup: (_host, _opts, cb) => cb(null, ips[0], 4),
        method: r.method,
        headers: r.headers,
      },
      (res) => {
        let n = 0
        const parts: Buffer[] = []
        res.on('data', (b: Buffer) => {
          n += b.length
          if (n > limit) res.destroy(unavailable())
          else parts.push(b)
        })
        res.on('error', () => fail(unavailable()))
        res.on('end', () => ok(decode(res.statusCode ?? 0, Buffer.concat(parts).toString())))
      },
    )
    req.on('error', () => fail(unavailable()))
    req.end(r.body)
  })
}

export async function send(r: Request): Promise<Reply> {
  try {
    if (r.cli) return await gitHubCLI(r)
    if (r.wordpress) return await wordpress(r)
    const res = await fetch(r.url, {
      method: r.method,
      headers: r.headers,
      body: r.body,
      redirect: 'manual',
      signal: AbortSignal.timeout(30000),
    })
    const parts: Buffer[] = []
    let size = 0
    if (res.body)
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        size += chunk.length
        if (size > limit) throw unavailable()
        parts.push(Buffer.from(chunk))
      }
    return decode(res.status, Buffer.concat(parts).toString())
  } catch (e) {
    if (e instanceof StepError) throw e
    throw unavailable()
  }
}
