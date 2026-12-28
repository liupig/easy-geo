import { z } from 'zod'
import { site, specFor, groups, regions, listPlatforms } from '../shared.ts'
import { Problem } from '../store.ts'
import { generateVariants } from '../ai.ts'
import { contentKind } from './draft.ts'
import { evidence, inspected } from '../publish-evidence.ts'
import { type Context, platform } from './context.ts'
const bufferKey = z.strictObject({
  token: z
    .string()
    .trim()
    .min(1)
    .max(8192)
    .regex(/^[!-~]+$/),
})
const remoteId = z.string().trim().min(1).max(256)
const connection = bufferKey.extend({
  channelId: remoteId,
  organizationId: remoteId,
  board: remoteId.optional(),
})
const platformFilter = z.strictObject({
  kind: contentKind.optional(),
  group: z
    .union([z.enum(Object.keys(groups) as (keyof typeof groups)[]), z.literal('global')])
    .optional(),
  region: z.enum(Object.keys(regions) as (keyof typeof regions)[]).optional(),
})
// Older clients used group=global before region became an independent filter.
function matchingPlatforms({ kind, group, region }: z.infer<typeof platformFilter>) {
  if (group === 'global') {
    if (region === 'cn') throw new Problem('地区筛选冲突')
    return listPlatforms(kind, undefined, 'global')
  }
  return listPlatforms(kind, group, region)
}

export function platformRoutes({ app, store, queue, draft, generator, validate }: Context) {
  app.get('/api/publishing/sources', () => ({ evidence, inspected }))
  app.get('/api/options', async (req) => {
    const query = platformFilter.extend({ platform: platform.optional() }).parse(req.query)
    const { kind, platform: id } = query
    const specs = matchingPlatforms(query)
      .filter((s) => !id || s.id === id)
      .flatMap((s) => s.kinds.filter((k) => !kind || k === kind).map((k) => specFor(s.id, k)))
    if (!specs.length) throw new Problem('没有符合条件的平台与内容类型')
    return {
      specs,
      usage:
        'owner 为 ai 的字段可由模型生成，setting 是可选设置，二者写入 variants[平台ID]。user 字段需用户提供，放在请求顶层。unmanaged 为未自动操作的站点选项。',
    }
  })
  let generating = false
  app.post('/api/ai/generate', async (req) => {
    const d = draft(req.body)
    const { platform: id } = z.strictObject({ platform: platform.optional() }).parse(req.query)
    if (generating) throw new Problem('本机正在生成其他文案，请稍后重试', 409)
    generating = true
    try {
      const result = await generateVariants(d, id ? [id] : d.platforms, generator)
      const checked = draft(result.draft)
      return { ...result, draft: checked, errors: validate(checked) }
    } finally {
      generating = false
    }
  })
  app.get('/api/platforms', async (req) => {
    const platforms = matchingPlatforms(platformFilter.parse(req.query))
    const accounts = store.accounts().filter((a) => platforms.some((p) => p.id === a.id))
    return { groups, regions, platforms, accounts }
  })
  app.post<{ Params: { id: string } }>('/api/platforms/:id/channels', async (req) => {
    const p = platform.parse(req.params.id)
    if (site(p).provider !== 'buffer') throw new Problem('请选择海外平台')
    return { channels: await queue.buffer.list(p, bufferKey.parse(req.body).token) }
  })
  app.post<{ Params: { id: string } }>('/api/platforms/:id/login', async (req, rep) => {
    const p = platform.parse(req.params.id)
    if (site(p).provider === 'buffer') {
      await queue.connect(p, connection.parse(req.body))
      return { accounts: store.accounts() }
    }
    if (req.body !== undefined && req.body !== null) z.strictObject({}).parse(req.body)
    queue.login(p)
    return rep.code(202).send({ accounts: store.accounts() })
  })
  app.post<{ Params: { id: string } }>('/api/platforms/:id/verify', async (req) =>
    queue.verify(platform.parse(req.params.id)),
  )
  app.delete<{ Params: { id: string } }>('/api/platforms/:id', async (req) => {
    queue.logout(platform.parse(req.params.id))
    return { accounts: store.accounts() }
  })
}
