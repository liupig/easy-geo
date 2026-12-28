import type { Platform } from '../catalog.ts'
import type { WorkLink } from './contracts.ts'
export function fromWork(p: Platform, workId: string): WorkLink {
  let url: string | undefined
  if (p === 'bilibili' && /^(BV[\da-zA-Z]{10}|\d+)$/.test(workId))
    url = 'https://www.bilibili.com/video/' + (workId.startsWith('BV') ? workId : 'av' + workId)
  if (p === 'douyin' && /^\d+$/.test(workId)) url = 'https://www.douyin.com/video/' + workId
  if (/^\d+$/.test(workId)) {
    if (p === 'zhihu') url = 'https://zhuanlan.zhihu.com/p/' + workId
    if (p === 'juejin') url = 'https://juejin.cn/post/' + workId
    if (p === 'toutiao') url = 'https://www.toutiao.com/article/' + workId
  }
  if (p === 'jianshu' && /^[\da-f]{6,32}$/i.test(workId)) url = 'https://www.jianshu.com/p/' + workId
  return { workId, url }
}

const articleRoutes: Partial<Record<Platform, [string, RegExp]>> = {
  zhihu: ['zhuanlan.zhihu.com', /^\/p\/(\d+)$/],
  juejin: ['juejin.cn', /^\/post\/(\d+)$/],
  toutiao: ['www.toutiao.com', /^\/article\/(\d+)$/],
  jianshu: ['www.jianshu.com', /^\/p\/([a-f\d]{6,32})$/i],
  csdn: ['blog.csdn.net', /^\/[\w-]+\/article\/details\/(\d+)$/],
  cnblogs: ['www.cnblogs.com', /^\/[\w-]+\/p\/(\d+)\.html$/],
}
export function articleLink(p: Platform, input: string): WorkLink | undefined {
  const route = articleRoutes[p]
  if (!route) return
  let u: URL
  try {
    u = new URL(input)
  } catch {
    return
  }
  if (u.protocol !== 'https:' || u.host !== route[0] || u.username || u.password) return
  const path = u.pathname.replace(/\/$/, '')
  const workId = route[1].exec(path)?.[1]
  if (workId) return { workId, url: u.origin + path }
}
export function checkLink(p: Platform, id: string | null, url?: string | null) {
  if (p === 'bilibili' && url?.startsWith('https://t.bilibili.com/')) {
    const workId = /^https:\/\/t\.bilibili\.com\/([1-9]\d{0,30})\/?$/.exec(url)?.[1]
    if (!workId || (id && id !== workId)) return
    return { workId, url: 'https://t.bilibili.com/' + workId }
  }
  const parsed = url ? articleLink(p, url) : undefined
  if (parsed) return id && parsed.workId !== id ? undefined : parsed
  if (!id) return
  const link = fromWork(p, id)
  if (link.url && (!url || new URL(url).origin + new URL(url).pathname.replace(/\/$/, '') === link.url))
    return link
}
