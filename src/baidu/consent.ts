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
    20030: '请确认当前应用未登记自定义回调地址，使用百度默认回调。',
    20031: '请检查百度应用的网盘权限。',
    20033: '百度授权服务繁忙，请稍后重试。',
  }
  return `百度拒绝了授权（${value}）。` + (errors[value] ?? '请检查百度页面提示。')
}

// Read only Baidu's completed HTTPS navigation. The loopback service is never a
// provider redirect. Do not send the confirmation code to any supplied URL.
export function baiduReturn(address: string) {
  if (address.length > 16384 || !URL.canParse(address)) return
  const url = new URL(address)
  if (url.username || url.password || url.hash || url.port || url.protocol !== 'https:') return
  if (
    !(url.hostname === 'pan.baidu.com' && url.pathname === '/union/oauth/authSuccess') &&
    !(url.hostname === 'openapi.baidu.com' && url.pathname === '/oauth/2.0/login_success')
  )
    return
  const states = url.searchParams.getAll('state')
  const codes = url.searchParams.getAll('code')
  if (
    !states[0] ||
    states.length > 2 ||
    states.some((v) => v !== states[0]) ||
    codes.length !== 1 ||
    !codes[0] ||
    codes[0].length > 8192 ||
    url.searchParams.has('error') ||
    url.searchParams.getAll('errno').some((n) => n !== '0') ||
    url.searchParams.has('access_token') ||
    url.searchParams.has('oauth_token')
  )
    return
  return { state: states[0], code: codes[0], redirect_uri: url.origin + url.pathname }
}
