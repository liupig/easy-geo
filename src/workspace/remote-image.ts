import { resolve4 } from 'node:dns/promises'
import { get } from 'node:https'
import { isIPv4 } from 'node:net'
import sharp from 'sharp'
import { canonicalLink } from './ledger.ts'
import { Problem } from './errors.ts'

export function publicAddress(address: string) {
  if (!isIPv4(address)) return false
  const [a, b, c] = address.split('.').map(Number)
  return !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113)
  )
}
export async function remoteImage(input: string) {
  const url = new URL(canonicalLink(input))
  if (/\.(local|internal|localhost|home|lan)$/i.test(url.hostname))
    throw new Problem('不允许访问本地网络')
  const limit = 20 * 1024 * 1024
  const signal = AbortSignal.timeout(12000)
  const endpoints = await Promise.race([
    resolve4(url.hostname).catch(() => [] as string[]),
    new Promise<string[]>((ok) => signal.addEventListener('abort', () => ok([]), { once: true })),
  ])
  if (!endpoints.length || !endpoints.every(publicAddress))
    throw new Problem('图片域名没有可用的公网 IPv4 地址')
  // Connect only to the vetted address, keeping the original hostname for TLS validation.
  const bytes = await new Promise<Buffer>((resolve, reject) => {
    const fail = () => reject(new Problem('下载失败，仅支持 20 MB 内的直连 HTTPS JPG / PNG 图片', 422))
    const req = get(
      url,
      { signal, agent: false, family: 4, lookup: (_name, _options, cb) => cb(null, endpoints[0], 4) },
      (res) => {
        if (
          res.statusCode !== 200 ||
          !/^image\/(png|jpeg)(;|$)/i.test(res.headers['content-type'] ?? '') ||
          Number(res.headers['content-length']) > limit
        ) {
          res.destroy()
          fail()
          return
        }
        let size = 0
        const parts: Buffer[] = []
        res.on('data', (buf: Buffer) => {
          size += buf.length
          if (size > limit) {
            res.destroy()
            fail()
          } else parts.push(buf)
        })
        res.on('error', fail)
        res.on('end', () => resolve(Buffer.concat(parts)))
      },
    )
    req.on('error', fail)
  })
  try {
    const img = sharp(bytes, { limitInputPixels: 50000000 }),
      meta = await img.metadata()
    if (!['png', 'jpeg'].includes(meta.format)) throw Error()
    const data = await img.rotate().jpeg({ quality: 94 }).toBuffer()
    if (data.length > limit) throw Error()
    return data
  } catch {
    throw new Problem('图片无法安全解码', 422)
  }
}
