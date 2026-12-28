import { networks } from './catalog.ts'
// Optional endpoint behind an operator's HTTPS proxy. Only route to this app's
// fixed loopback callback, never to a caller-supplied host or return URL.
export function loopbackRedirect(path: string) {
  const input = new URL(path, 'http://localhost')
  const p = networks.find((site) => input.pathname === '/direct/callback/' + site)
  if (!p || !['state', 'code', 'error'].every((k) => input.searchParams.getAll(k).length <= 1)) return
  const state = input.searchParams.get('state') ?? ''
  const code = input.searchParams.get('code')
  const error = input.searchParams.get('error')
  if (!/^[\w-]{16,128}$/.test(state) || (!error && !code) || (code && code.length > 4096)) return
  const dest = new URL('http://127.0.0.1:17321/direct/callback/' + p)
  dest.searchParams.set('state', state)
  if (error) dest.searchParams.set('error', 'access_denied')
  else dest.searchParams.set('code', code!)
  return dest.href
}
