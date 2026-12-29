// Keep this mapping local. Provider messages and callback URLs can contain secrets.
export function baiduConsentMessage(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || Math.abs(value) > 99999999)
    return '无法识别百度授权结果，请检查百度页面提示。'
  if (value === 0) return '百度已接受授权，等待浏览器返回 Easy GEO。'
  const errors: Record<number, string> = {
    10110: '百度登录已失效，请重新登录。',
    10200: '应用权限已变更，请重新打开授权页。',
    10201: '所选文件夹已失效，请重新选择。',
    10202: '百度未能生成授权，请稍后重试。',
    10203: '百度未能加载目录，请稍后重试。',
    10204: '安全校验已过期，请重新打开授权页。',
    10205: '请检查应用是否已上线。',
    20006: '百度登录已失效，请重新登录。',
    20025: '请检查授权参数。',
    20030: '请核对百度应用安全设置中的完整回调地址。',
    20031: '请检查百度应用的网盘权限。',
    20033: '百度授权服务繁忙，请稍后重试。',
  }
  return `百度拒绝了授权（${value}）。` + (errors[value] ?? '请检查百度页面提示。')
}

export function checkCallback(url: URL, state: string) {
  const values = url.searchParams.getAll('state')
  if (!values.length) return '回调未携带登录标识。'
  if (values.some((v) => v !== state)) return '回调与当前登录不匹配。'
  if (values.length > 1) return '回调重复携带了相同的登录标识。'
  if (url.searchParams.has('errno') && url.searchParams.get('errno') !== '0') return '回调携带百度错误。'
  if (!url.searchParams.has('code')) return '回调未携带授权码。'
  return '登录标识匹配，已收到授权码。'
}
