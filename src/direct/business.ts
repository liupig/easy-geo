import { Problem } from '../workspace/errors.ts'
import {
  accepted,
  enc,
  json,
  li,
  liHeaders,
  pin,
  required,
  type Context,
  type FilePart,
} from './http.ts'

function local(v: string) {
  const [y, m, d, h, min, s] = v.split(/[T:\-]/).map(Number)
  return { date: { year: y, month: m, day: d }, time: { hours: h, minutes: min, seconds: s || 0 } }
}
export async function googleBusiness({ net, account, auth, d, begin, record }: Context) {
  const item: Record<string, unknown> = {
    languageCode: 'zh-CN',
    summary: d.text,
    topicType: d.format === 'update' ? 'STANDARD' : d.format.toUpperCase(),
  }
  if (d.assets.length) item.media = [{ mediaFormat: 'PHOTO', sourceUrl: d.assets[0].url }]
  if (d.format !== 'update') {
    const start = local(d.start!),
      end = local(d.end!)
    item.event = {
      title: d.title,
      schedule: { startDate: start.date, startTime: start.time, endDate: end.date, endTime: end.time },
    }
  }
  if (d.format === 'offer') item.offer = { couponCode: d.coupon, redeemOnlineUrl: d.link }
  else if (d.link) item.callToAction = { actionType: 'LEARN_MORE', url: d.link }
  begin()
  const r = await net.data(
    'https://mybusiness.googleapis.com/v4/' + account.id + '/localPosts',
    auth.token,
    json(item),
  )
  const id = required(r.name)
  if (!id.startsWith(account.id + '/localPosts/')) throw new Problem('商家回执与所选门店不符')
  record(id, r.searchUrl)
  if (r.state === 'REJECTED') return { state: 'rejected', message: 'Google 已拒绝该动态' } as const
  return r.state === 'PROCESSING'
    ? ({ state: 'pending', message: 'Google 正在处理商家动态' } as const)
    : accepted
}

async function linkedinMedia(ctx: Context, part: FilePart) {
  const { account, auth, net } = ctx
  const kind = part.file.type.startsWith('image/')
    ? 'image'
    : part.file.type === 'application/pdf'
      ? 'document'
      : 'video'
  const video = kind === 'video'
  const endpoint = li + kind + 's'
  const params = video
    ? { fileSizeBytes: part.file.size, uploadCaptions: false, uploadThumbnail: false }
    : {}
  const uploadRequest = (data: unknown) => ({
    ...json(data),
    headers: { ...liHeaders, 'Content-Type': 'application/json' },
  })
  const { value: v } = await net.data(
    endpoint + '?action=initializeUpload',
    auth.token,
    uploadRequest({ initializeUploadRequest: { owner: account.id, ...params } }),
  )
  const urn = required(v?.[kind], 'LinkedIn 附件编号')
  const parts = video
    ? v.uploadInstructions
    : [{ firstByte: 0, lastByte: part.file.size - 1, uploadUrl: v.uploadUrl }]
  let offset = 0
  const uploadedPartIds: string[] = []
  for (const item of parts) {
    const end = item.lastByte + 1
    if (item.firstByte !== offset || !Number.isSafeInteger(end) || end <= offset || end > part.file.size)
      throw new Problem('LinkedIn 分片范围异常')
    const u = new URL(item.uploadUrl)
    if (!/(^|\.)linkedin\.com$/.test(u.hostname)) throw new Problem('LinkedIn 上传地址不受信任')
    const r = await net.raw(
      u.href,
      {
        method: 'PUT',
        body: part.file.slice(offset, end),
        headers: { 'Content-Type': 'application/octet-stream' },
      },
      auth.token,
    )
    if (video)
      uploadedPartIds.push(required(r.headers.get('etag'), '视频分片回执').replace(/^"(.+)"$/, '$1'))
    offset = end
  }
  if (offset !== part.file.size) throw new Problem('LinkedIn 附件未完整上传')
  if (video) {
    // LinkedIn can acknowledge finalization with an empty 200 response.
    await net.raw(
      endpoint + '?action=finalizeUpload',
      uploadRequest({
        finalizeUploadRequest: { video: urn, uploadToken: v.uploadToken ?? '', uploadedPartIds },
      }),
      auth.token,
    )
    await net.poll(async () => {
      const current = await net.data(endpoint + '/' + enc(urn), auth.token, { headers: liHeaders })
      if (current.id !== urn) throw new Problem('LinkedIn 视频编号不匹配')
      if (current.status === 'AVAILABLE') return true
      if (current.status === 'PROCESSING_FAILED') throw new Problem('LinkedIn 视频处理失败')
    }, 90)
  }
  return urn
}
export async function linkedin(ctx: Context) {
  const { account, auth, d, net, files, begin, record } = ctx
  const images = []
  for (const f of files) images.push({ id: await linkedinMedia(ctx, f) })
  const content =
    images.length > 1
      ? { multiImage: { images } }
      : images.length
        ? { media: { ...images[0], title: d.title || undefined } }
        : undefined
  // Escape reserved characters in LinkedIn's commentary syntax.
  const commentary = d.text.replace(/[\\|{}@\[\]()<>#*_~]/g, '\\$&')
  const post = {
    author: account.id,
    commentary,
    visibility: 'PUBLIC',
    distribution: {
      feedDistribution: 'MAIN_FEED',
      targetEntities: [],
      thirdPartyDistributionChannels: [],
    },
    content,
    lifecycleState: 'PUBLISHED',
    isReshareDisabledByAuthor: false,
  }
  begin()
  const r = await net.raw(
    li + 'posts',
    { ...json(post), headers: { ...liHeaders, 'Content-Type': 'application/json' } },
    auth.token,
  )
  const id = required(r.headers.get('x-restli-id'))
  record(id, 'https://www.linkedin.com/feed/update/' + id + '/')
  return accepted
}
export async function pinterest({ net, d, auth, files, begin, record }: Context) {
  const { file, name } = files[0]
  const board = await net.data(pin + 'boards/' + enc(d.board!), auth.token)
  if (board.id !== d.board) throw new Problem('未确认画板，已停止')
  let source: Record<string, string>
  if (file.type.startsWith('video/')) {
    const v = await net.data(pin + 'media', auth.token, json({ media_type: 'video' }))
    const id = required(v.media_id, '视频编号')
    const body = new FormData()
    for (const [k, val] of Object.entries(v.upload_parameters)) body.append(k, String(val))
    body.append('file', file, name)
    await net.raw(v.upload_url, { method: 'POST', body })
    await net.poll(async () => {
      const r = await net.data(pin + 'media/' + enc(id), auth.token)
      if (r.status === 'failed') throw new Problem('Pinterest 视频处理失败')
      if (r.status === 'succeeded') return true
    }, 90)
    source = { source_type: 'video_id', media_id: id, cover_image_url: d.coverUrl! }
  } else
    source = {
      source_type: 'image_base64',
      content_type: file.type,
      data: Buffer.from(await file.arrayBuffer()).toString('base64'),
    }
  begin()
  const r = await net.data(
    pin + 'pins',
    auth.token,
    json({ board_id: d.board, title: d.title, description: d.text, link: d.link, media_source: source }),
  )
  const id = required(r.id)
  if (r.board_id && r.board_id !== d.board) throw new Problem('画板与回执不匹配')
  record(id, 'https://www.pinterest.com/pin/' + enc(id) + '/')
  return accepted
}
