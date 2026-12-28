import { Problem } from '../workspace/errors.ts'
import type { Identity, Network } from './catalog.ts'
import { graph, enc, required, type Auth, type Http } from './http.ts'

// Only the public identity crosses the local UI boundary. Keep the original user
// token server-side until the chosen destination has been checked again.
export async function destinations(net: Http, p: Network, auth: Auth): Promise<Identity[] | undefined> {
  if (auth.target || !['facebook', 'googlebusiness', 'youtube'].includes(p)) return
  const found = new Map<string, Identity>()
  function option(id: unknown, label: unknown) {
    const key = required(id, '发布身份')
    found.set(key, { id: key, label: required(label, '账号名称') })
  }
  async function* list(endpoint: string, field: string, meta = false) {
    let cursor = ''
    const seen = new Set<string>()
    do {
      if (seen.has(cursor) || seen.size >= 50)
        throw new Problem('发布目标列表未能完整读取，请联系服务管理员')
      seen.add(cursor)
      const url = new URL(endpoint)
      if (cursor) url.searchParams.set(meta ? 'after' : 'pageToken', cursor)
      const page = await net.data(url.href, auth.token)
      for (const value of page[field] ?? []) yield value
      cursor = meta
        ? page.paging?.next
          ? required(page.paging?.cursors?.after, '下一页编号')
          : ''
        : page.nextPageToken
    } while (cursor)
  }
  if (p === 'facebook') {
    for await (const v of list(graph + '/me/accounts?fields=id,name&limit=100', 'data', true))
      if (/^\d+$/.test(v.id)) option(v.id, v.name)
  } else if (p === 'youtube') {
    for await (const v of list(
      'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true&maxResults=50',
      'items',
    ))
      option(v.id, v.snippet?.title)
  } else {
    for await (const account of list(
      'https://mybusinessaccountmanagement.googleapis.com/v1/accounts',
      'accounts',
    )) {
      if (!/^accounts\/\d+$/.test(account.name)) continue
      const address =
        'https://mybusinessbusinessinformation.googleapis.com/v1/' +
        account.name +
        '/locations?readMask=' +
        enc('name,title,storeCode') +
        '&pageSize=100'
      for await (const loc of list(address, 'locations')) {
        if (!/^locations\/\d+$/.test(loc.name)) continue
        option(
          account.name + '/' + loc.name,
          [account.accountName, loc.title, loc.storeCode].filter(Boolean).join(' · '),
        )
      }
    }
  }
  if (!found.size) throw new Problem('未找到可管理的频道、主页或门店，请检查所选账号和已授予的权限')
  return Array.from(found.values())
}
