import { Problem } from '../workspace/errors.ts'
import { segments } from './catalog.ts'
import { graph, insta, threads, form, required, enc, accepted, type Context } from './http.ts'

export async function facebook({ account, auth, d, files, net, begin, record }: Context) {
  const page = graph + '/' + enc(account.id)
  if (d.format === 'video') {
    const body = form({ description: d.text })
    body.set('source', files[0].file, files[0].name)
    begin()
    const r = await net.data(page + '/videos', auth.token, { method: 'POST', body })
    const id = required(r.id)
    record(id, 'https://www.facebook.com/watch/?v=' + enc(id))
  } else {
    const params = new URLSearchParams({ message: d.text })
    for (const [i, f] of files.entries()) {
      const body = form({ published: 'false' })
      body.set('source', f.file, f.name)
      const r = await net.data(page + '/photos', auth.token, { method: 'POST', body })
      params.set('attached_media[' + i + ']', JSON.stringify({ media_fbid: required(r.id, '照片编号') }))
    }
    begin()
    const r = await net.data(page + '/feed', auth.token, { method: 'POST', body: params })
    const id = required(r.id)
    record(id, 'https://www.facebook.com/' + enc(id))
  }
  return accepted
}
// Containers can be created without a visible post. Only the publish call commits.
export async function containerPost(ctx: Context, isIG: boolean) {
  const { d, auth, net, begin, record, account } = ctx
  const base = isIG ? insta : threads
  const owner = base + '/' + enc(account.id)
  const create = async (fields: Record<string, string>) => {
    const v = await net.data(owner + (isIG ? '/media' : '/threads'), auth.token, {
      method: 'POST',
      body: new URLSearchParams(fields),
    })
    const id = required(v.id, '容器编号')
    await net.poll(async () => {
      const k = isIG ? 'status_code' : 'status'
      const r = await net.data(base + '/' + enc(id) + '?fields=' + k, auth.token)
      if (r[k] === 'FINISHED') return true
      if (['ERROR', 'EXPIRED', 'PUBLISHED'].includes(r[k]))
        throw new Problem('媒体容器已失效、已发布或无法处理')
    }, 90)
    return id
  }
  let parent: string | undefined
  for (const text of segments(d)) {
    const params: Record<string, string> = {}
    if (text) params[isIG ? 'caption' : 'text'] = text
    if (parent) params.reply_to_id = parent
    if (isIG && d.ai) params.is_ai_generated = 'true'
    if (!isIG && d.ai) params.is_made_with_ai = 'true'
    if (!d.assets.length) params.media_type = 'TEXT'
    const children: string[] = []
    for (const asset of d.assets) {
      const video = asset.kind === 'video'
      const part: Record<string, string> = { [video ? 'video_url' : 'image_url']: asset.url! }
      if (!isIG || video) part.media_type = video ? 'VIDEO' : 'IMAGE'
      if (d.assets.length > 1) {
        part.is_carousel_item = 'true'
        children.push(await create(part))
      } else Object.assign(params, part)
    }
    if (children.length) {
      params.media_type = 'CAROUSEL'
      params.children = children.join(',')
    }
    if (d.format === 'reel') {
      params.media_type = 'REELS'
      params.share_to_feed = 'true'
    }
    if (d.format === 'story') params.media_type = 'STORIES'
    const id = await create(params)
    begin()
    const r = await net.data(owner + (isIG ? '/media_publish' : '/threads_publish'), auth.token, {
      method: 'POST',
      body: new URLSearchParams({ creation_id: id }),
    })
    parent = required(r.id)
    record(parent)
  }
  return accepted
}
