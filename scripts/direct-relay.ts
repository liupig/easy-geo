import { createServer } from 'node:http'
import { loopbackRedirect } from '../src/direct/relay.ts'
// Optional HTTPS gateway backend. The proxy must not log authorization queries.
createServer((request, response) => {
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('Referrer-Policy', 'no-referrer')
  response.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
  let url: string | undefined
  try {
    if (request.method === 'GET' && request.url) url = loopbackRedirect(request.url)
  } catch {}
  if (url) response.writeHead(302, { Location: url })
  else response.writeHead(400)
  response.end()
}).listen(18328, '127.0.0.1')
