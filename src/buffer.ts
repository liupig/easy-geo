import { openAsBlob } from 'node:fs'
import { basename } from 'node:path'
import { z } from 'zod'
import { seal } from './session.ts'
import { bufferAdapter } from './platforms/index.ts'
import { Expired, StepError } from './platforms/tools.ts'
import { caption, lengthFor, specFor, type Draft, type Platform } from './shared.ts'

const endpoint = 'https://api.buffer.com'
const uploads = 'https://uploads.buffer.com'
const partSize = 48 * 1024 ** 2
const id = z.string().min(1).max(256)
const target = z.object({
  id,
  service: id,
  organizationId: id,
  name: z.string(),
  displayName: z.string().nullable(),
  type: id,
  isDisconnected: z.boolean(),
  isLocked: z.boolean(),
  metadata: z
    .object({
      boards: z.array(z.object({ serviceId: id, name: z.string() })).optional(),
      maxCharacters: z.number().int().positive().optional(),
    })
    .nullish(),
})
const binding = z.object({
  token: z.string().min(1).max(8192),
  channelId: id,
  organizationId: id,
  board: id.optional(),
})
const remote = z.object({
  externalLink: z.string().nullish(),
  dueAt: z.iso.datetime({ offset: true }).nullish(),
  sentAt: z.iso.datetime({ offset: true }).nullish(),
  allowedActions: z.array(z.string()).optional(),
  id,
  channelId: id,
  status: z.enum(['sent', 'sending', 'scheduled', 'error', 'needs_approval', 'draft']),
})
export type RemotePost = z.infer<typeof remote>
type Binding = z.infer<typeof binding>
type Channel = z.infer<typeof target>
export type BufferChoice = { channelId: string; organizationId: string; board?: string; label: string }
const fields =
  'id service organizationId name displayName type isDisconnected isLocked metadata { ... on PinterestMetadata {boards {serviceId name}} ... on MastodonMetadata {maxCharacters} }'
export class Refused extends StepError {}
function choices(p: Platform, c: Channel): BufferChoice[] {
  const a = bufferAdapter(p)
  if (c.service !== a.service || c.isDisconnected || c.isLocked) return []
  if (
    (c.service === 'instagram' && c.type === 'profile') ||
    (c.service === 'facebook' && c.type === 'group')
  )
    return []
  const entry = {
    channelId: c.id,
    organizationId: c.organizationId,
    label: (c.displayName || c.name) + ' · ' + c.name,
  }
  return c.service === 'pinterest'
    ? (c.metadata?.boards ?? []).map((b) => ({
        ...entry,
        board: b.serviceId,
        label: entry.label + ' / ' + b.name,
      }))
    : [entry]
}

export class BufferClient {
  constructor(
    private request: typeof fetch = fetch,
    private protect: typeof seal = seal,
  ) {}
  private async send(url: string, token: string, init: RequestInit) {
    const headers = new Headers(init.headers)
    headers.set('Authorization', 'Bearer ' + token)
    const r = await this.request(url, {
      ...init,
      headers,
      signal: AbortSignal.timeout(url === endpoint ? 30000 : 300000),
      redirect: 'error',
    }).catch(() => {
      throw new StepError('无法连接 Buffer，请检查网络。若已提交请先核实渠道记录')
    })
    if (r.status === 401) throw new Expired('Buffer 密钥失效，请重新连接')
    if (r.status === 403) throw new StepError('Buffer 权限不足，请检查渠道、发帖和素材权限')
    if (r.status === 429) throw new StepError('Buffer 请求频率超限，请稍后核实')
    if (!r.ok) throw new StepError('Buffer 请求未成功，HTTP ' + r.status)
    return r
  }
  private async query<T>(
    token: string,
    query: string,
    variables: object,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const r = await this.send(endpoint, token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
    })
    const value = (await r.json().catch(() => null)) as { data?: unknown; errors?: unknown[] } | null
    const parsed = schema.safeParse(value?.data)
    if (!parsed.success || value?.errors?.length)
      throw new StepError('Buffer 未返回完整结果，请核实密钥、权限和渠道状态')
    return parsed.data
  }
  async list(p: Platform, token: string) {
    const data = await this.query(
      token,
      'query Organizations { account { organizations { id name } } }',
      {},
      z.object({ account: z.object({ organizations: z.array(z.object({ id, name: z.string() })) }) }),
    )
    const rows: BufferChoice[] = []
    for (const org of data.account.organizations) {
      const data = await this.query(
        token,
        'query Channels($input: ChannelsInput!) { channels(input:$input) { ' + fields + ' } }',
        { input: { organizationId: org.id } },
        z.object({ channels: z.array(target) }),
      )
      for (const c of data.channels)
        if (c.organizationId === org.id)
          for (const row of choices(p, c)) rows.push({ ...row, label: org.name + ' / ' + row.label })
    }
    return rows
  }
  private async check(p: Platform, s: Binding) {
    const { channel } = await this.query(
      s.token,
      'query Channel($input: ChannelInput!) { channel(input:$input) { ' + fields + ' } }',
      { input: { id: s.channelId } },
      z.object({ channel: target.nullable() }),
    )
    const found =
      channel &&
      choices(p, channel).find(
        (c) =>
          c.channelId === s.channelId && c.organizationId === s.organizationId && c.board === s.board,
      )
    if (!channel || !found)
      throw new Expired('Buffer 账号或画板不匹配、已断开或不支持自动发布，请重新选择')
    return { label: found.label, max: channel.metadata?.maxCharacters }
  }
  async connect(p: Platform, input: Binding) {
    const s = binding.parse(input)
    const { label } = await this.check(p, s)
    return { label, session: await this.protect(JSON.stringify(s)) }
  }
  private async restore(session: string) {
    try {
      return binding.parse(JSON.parse(await this.protect(session, true)))
    } catch {
      throw new Expired('无法读取 Buffer 授权，请重新连接')
    }
  }
  async verify(p: Platform, session: string) {
    return this.check(p, await this.restore(session))
  }
  private async upload(s: Binding, path: string, type: 'video' | 'image') {
    const file = await openAsBlob(path)
    if (!file.size || file.size > 1024 ** 3) throw new StepError('Buffer 素材大小无效')
    const b64 = (str: string) => Buffer.from(str).toString('base64')
    const headers = { 'Tus-Resumable': '1.0.0', 'Content-Type': 'application/offset+octet-stream' }
    const parts = file.size > partSize
    let r = await this.send(uploads + '/uploads', s.token, {
      method: 'POST',
      headers: {
        ...headers,
        'Upload-Length': String(file.size),
        'Upload-Metadata':
          'filename ' + b64(basename(path)) + ',organizationId ' + b64(s.organizationId),
      },
      body: parts ? undefined : file,
    })
    if (r.status !== 201) throw new StepError('Buffer 未确认创建上传')
    if (parts) {
      const location = r.headers.get('Location')
      const u = location ? new URL(location, uploads) : null
      if (!u || u.origin !== uploads || !u.pathname.startsWith('/uploads/') || u.username || u.password)
        throw new StepError('Buffer 上传地址异常')
      for (let offset = 0; offset < file.size; offset += partSize) {
        const end = Math.min(file.size, offset + partSize)
        r = await this.send(u.href, s.token, {
          method: 'PATCH',
          headers: { ...headers, 'Upload-Offset': String(offset) },
          body: file.slice(offset, end),
        })
        if (
          end < file.size
            ? r.status !== 204 || Number(r.headers.get('Upload-Offset')) !== end
            : r.status !== 200
        )
          throw new StepError('Buffer 未确认分段上传，已停止提交')
      }
    }
    const asset = z
      .object({ id, status: z.literal('ready'), type: z.literal(type) })
      .safeParse(await r.json().catch(() => null))
    if (!asset.success) throw new StepError('Buffer 素材未就绪或类型错误，未提交')
    return { [type]: { id: asset.data.id } }
  }
  async publish(
    p: Platform,
    session: string,
    d: Draft,
    files: string[],
    commit: () => void,
    scheduled?: number,
  ) {
    if (p === 'youtube' && (d.kind !== 'video' || d.youtubeWeb))
      throw new StepError('该稿件需要 YouTube 网页登录')
    const s = await this.restore(session)
    const a = bufferAdapter(p)
    const { max } = await this.check(p, s)
    const spec = specFor(p, d.kind)
    const text = caption(spec, d)
    if (max && lengthFor(spec, text) > max) throw new StepError('该渠道的文案上限是 ' + max + ' 字')
    const assets = []
    for (const file of files)
      assets.push(await this.upload(s, file, d.kind === 'video' ? 'video' : 'image'))
    const input = {
      channelId: s.channelId,
      text,
      assets,
      metadata: a.metadata?.(d, s.board),
      mode: scheduled ? 'customScheduled' : 'shareNow',
      ...(scheduled ? { dueAt: new Date(scheduled).toISOString() } : {}),
      schedulingType: 'automatic',
      needsApproval: false,
    }
    commit()
    const { createPost: result } = await this.query(
      s.token,
      'mutation Create($input: CreatePostInput!) { createPost(input:$input) { __typename ... on PostActionSuccess { post {id channelId status dueAt sentAt externalLink} } ... on MutationError { message } } }',
      { input },
      z.object({
        createPost: z.object({
          __typename: id,
          post: remote.optional(),
          message: z.string().optional(),
        }),
      }),
    )
    if (
      !result.post &&
      result.message &&
      /^(InvalidInputError|ValidationError|LimitReachedError|UnauthorizedError|NotFoundError)$/.test(
        result.__typename,
      )
    )
      throw new Refused('Buffer 拒绝创建稿件，请核对投稿字段、素材和渠道权限')
    if (
      result.__typename !== 'PostActionSuccess' ||
      !result.post ||
      result.post.channelId !== s.channelId
    )
      throw new StepError('未收到匹配的 Buffer 回执，请先核实渠道记录')
    return result.post
  }
  async reschedule(session: string, postId: string, due: number | null) {
    const current = await this.sync(session, postId)
    if (current.status !== 'scheduled') throw new StepError('远端当前状态不允许修改预约')
    const s = await this.restore(session)
    if (due === null) {
      if (!current.allowedActions?.includes('deletePost'))
        throw new StepError('请前往 Buffer 取消原预约')
      await this.query(
        s.token,
        'mutation Cancel($input:DeletePostInput!){deletePost(input:$input){__typename}}',
        { input: { id: postId } },
        z.object({ deletePost: z.object({ __typename: z.literal('DeletePostSuccess') }) }),
      )
      return
    }
    if (!current.allowedActions?.includes('updatePostSchedule'))
      throw new StepError('请前往 Buffer 更改预约')
    const { editPost } = await this.query(
      s.token,
      'mutation Move($input:EditPostInput!){editPost(input:$input){__typename ... on PostActionSuccess{post{id channelId status dueAt}}}}',
      { input: { id: postId, mode: 'customScheduled', dueAt: new Date(due).toISOString() } },
      z.object({ editPost: z.object({ __typename: z.literal('PostActionSuccess'), post: remote }) }),
    )
    const post = editPost.post
    if (
      post.id !== postId ||
      post.channelId !== s.channelId ||
      post.status !== 'scheduled' ||
      Date.parse(post.dueAt ?? '') !== due
    )
      throw new StepError('远端预约与新时间不一致，请核实')
    return post
  }
  async sync(session: string, postId: string) {
    const s = await this.restore(session)
    const { post } = await this.query(
      s.token,
      'query Post($input: PostInput!) { post(input:$input) {id channelId status dueAt sentAt externalLink allowedActions} }',
      { input: { id: postId } },
      z.object({ post: remote }),
    )
    if (post.id !== postId || post.channelId !== s.channelId)
      throw new StepError('回执与原稿件或当前渠道不匹配')
    return post
  }
}
