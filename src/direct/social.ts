import { Problem } from '../workspace/errors.ts'
import { segments } from './catalog.ts'
import { json, required, form, instance, accepted, bsky, enc, type Context } from './http.ts'

const media = 'https://api.x.com/2/media/upload'
async function xMedia({ net, auth }: Context, file: Blob) {
  const init = await net.data(
    media + '/initialize',
    auth.token,
    json({
      media_type: file.type,
      total_bytes: file.size,
      media_category: file.type.startsWith('video/') ? 'tweet_video' : 'tweet_image',
    }),
  )
  const id = required(init.data?.id, '媒体编号')
  const piece = 4 * 1024 * 1024
  for (let i = 0; i < file.size; i += piece) {
    const body = form({ segment_index: String(i / piece), media: file.slice(i, i + piece, file.type) })
    await net.raw(media + '/' + enc(id) + '/append', { method: 'POST', body }, auth.token)
  }
  const v = await net.data(media + '/' + enc(id) + '/finalize', auth.token, { method: 'POST' })
  if (v.data?.processing_info)
    await net.poll(async () => {
      const r = await net.data(media + '?command=STATUS&media_id=' + enc(id), auth.token)
      const state = r.data?.processing_info?.state
      if (state === 'failed') throw new Problem('X 媒体处理失败')
      if (state === 'succeeded') return true
    })
  return id
}
export async function postX(ctx: Context) {
  const { auth, files, d, net, begin, record } = ctx
  const ids: string[] = []
  for (const f of files) ids.push(await xMedia(ctx, f.file))
  let parent: string | undefined
  for (const text of segments(d)) {
    begin()
    const r = await net.data(
      'https://api.x.com/2/tweets',
      auth.token,
      json({
        text: text || undefined,
        media: !parent && ids.length ? { media_ids: ids } : undefined,
        reply: parent ? { in_reply_to_tweet_id: parent } : undefined,
      }),
    )
    parent = required(r.data?.id)
    record(parent, 'https://x.com/i/status/' + enc(parent))
  }
  return accepted
}
export async function mastodon(ctx: Context) {
  const { account, auth, d, files, key, net, begin, record } = ctx
  const ids: string[] = []
  for (const f of files) {
    const body = new FormData()
    body.set('file', f.file, f.name)
    const result = await net.data(instance() + '/api/v2/media', auth.token, { method: 'POST', body })
    const id = required(result.id, '附件编号')
    if (!result.url)
      await net.poll(async () => {
        const r = await net.raw(instance() + '/api/v1/media/' + enc(id), {}, auth.token)
        if (r.status === 206 || r.status === 202) return
        const ready = await r.json()
        if (ready.id === id && ready.url) return true
      })
    ids.push(id)
  }
  let parent: string | undefined
  let i = 0
  for (const text of segments(d)) {
    const init = json({ status: text, media_ids: parent ? [] : ids, in_reply_to_id: parent })
    const headers = new Headers(init.headers)
    headers.set('Idempotency-Key', key + '-' + i++)
    begin()
    const r = await net.data(instance() + '/api/v1/statuses', auth.token, { ...init, headers })
    if (r.account?.id !== account.id) throw new Problem('回执的账号不匹配')
    parent = required(r.id)
    record(parent, r.url)
  }
  return accepted
}
async function blueVideo(ctx: Context, file: Blob) {
  const { net, auth, account } = ctx
  if (!auth.pds) throw new Problem('无法确定 Bluesky 账号所在的 PDS')
  const q = new URLSearchParams({
    aud: 'did:web:' + new URL(auth.pds).host,
    lxm: 'com.atproto.repo.uploadBlob',
    exp: String(Math.floor(Date.now() / 1000) + 1800),
  })
  const service = await net.data(bsky + 'com.atproto.server.getServiceAuth?' + q, auth.token)
  const endpoint = 'https://video.bsky.app/xrpc/app.bsky.video.'
  const initial = await net.data(
    endpoint + 'uploadVideo?did=' + enc(account.id) + '&name=video.mp4',
    required(service.token, '视频服务授权'),
    { method: 'POST', body: file, headers: { 'Content-Type': file.type } },
  )
  const job = initial.jobStatus ?? initial
  if (job.blob) return job.blob
  const id = required(job.jobId, '视频任务编号')
  return net.poll(async () => {
    const v = await net.data(endpoint + 'getJobStatus?jobId=' + enc(id))
    const j = v.jobStatus
    if (j?.blob) return j.blob
    if (j?.state === 'JOB_STATE_FAILED' || j?.error) throw new Problem('Bluesky 视频处理失败')
  }, 90)
}
function facets(text: string) {
  return Array.from(text.matchAll(/https?:\/\/[^\s<>"，。！？]+/giu), (m) => {
    const byteStart = Buffer.byteLength(text.slice(0, m.index))
    return {
      index: { byteStart, byteEnd: byteStart + Buffer.byteLength(m[0]) },
      features: [{ $type: 'app.bsky.richtext.facet#link', uri: m[0] }],
    }
  })
}
export async function bluesky(ctx: Context) {
  const { net, auth, d, files, account, begin, record } = ctx
  let embed: unknown
  if (d.format === 'video')
    embed = { $type: 'app.bsky.embed.video', video: await blueVideo(ctx, files[0].file) }
  else if (files.length) {
    const images = []
    for (const { file } of files) {
      const v = await net.data(bsky + 'com.atproto.repo.uploadBlob', auth.token, {
        method: 'POST',
        headers: { 'Content-Type': file.type },
        body: file,
      })
      if (!v.blob?.ref) throw new Problem('Bluesky 未确认图片上传')
      images.push({ image: v.blob, alt: '' })
    }
    embed = { $type: 'app.bsky.embed.images', images }
  }
  type Ref = { uri: string; cid: string }
  let root: Ref | undefined, parent: Ref | undefined
  for (const text of segments(d)) {
    const post = {
      $type: 'app.bsky.feed.post',
      text,
      createdAt: new Date().toISOString(),
      facets: facets(text),
      embed: parent ? undefined : embed,
      reply: parent ? { root, parent } : undefined,
    }
    begin()
    const r = await net.data(
      bsky + 'com.atproto.repo.createRecord',
      auth.token,
      json({ repo: account.id, collection: 'app.bsky.feed.post', record: post }),
    )
    const uri = required(r.uri)
    if (!uri.startsWith('at://' + account.id + '/app.bsky.feed.post/'))
      throw new Problem('回执发布身份不匹配')
    parent = { uri, cid: required(r.cid, '内容编号') }
    root ??= parent
    record(uri, 'https://bsky.app/profile/' + account.id + '/post/' + enc(uri.split('/').at(-1)!))
  }
  return accepted
}
