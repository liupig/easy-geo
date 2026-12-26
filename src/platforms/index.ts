import type { Platform } from '../shared.ts'
import type { Adapter } from './tools.ts'
import { douyin } from './douyin.ts'
import { xiaohongshu } from './xiaohongshu.ts'
import { bilibili } from './bilibili.ts'
import { kuaishou } from './kuaishou.ts'
import { weibo } from './weibo.ts'
import { csdn } from './csdn.ts'
import { juejin } from './juejin.ts'
import { zhihu } from './zhihu.ts'
import { toutiao } from './toutiao.ts'
import { cnblogs } from './cnblogs.ts'

export const adapters: Record<Platform, Adapter> = {
  douyin,
  xiaohongshu,
  bilibili,
  kuaishou,
  weibo,
  csdn,
  juejin,
  zhihu,
  toutiao,
  cnblogs,
}
