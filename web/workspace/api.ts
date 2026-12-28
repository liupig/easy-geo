export async function api<T>(
  url: string,
  method = 'GET',
  body?: unknown,
  key?: string,
  extra: Record<string, string> = {},
): Promise<T> {
  const headers: Record<string, string> = { 'X-Easy-Geo': 'web', ...extra }
  if (key) headers['Idempotency-Key'] = key
  const file = body instanceof FormData
  if (body && !file) headers['Content-Type'] = 'application/json'
  const res = await fetch('/api/' + url, {
    method,
    headers,
    body: file ? body : body ? JSON.stringify(body) : undefined,
  })
  const out = await res.json()
  if (!res.ok) throw new Error(out.error || '请求失败')
  return out
}
