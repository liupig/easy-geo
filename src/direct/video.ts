import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { Problem } from '../workspace/errors.ts'
import {
  required,
  accepted,
  pending,
  tik,
  json,
  enc,
  type Context,
  type Http,
  type Outcome,
} from './http.ts'
import type { Identity } from './catalog.ts'

export async function inspectVideo(path: string) {
  const info = await promisify(execFile)(
    'ffprobe',
    [
      '-v',
      'error',
      '-protocol_whitelist',
      'file,pipe',
      '-f',
      'mov',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height:stream_side_data=rotation:format=duration',
      '-of',
      'json',
      path,
    ],
    { windowsHide: true, timeout: 25000 },
  ).catch(() => {
    throw new Problem('请安装 FFprobe，或检查视频是否损坏')
  })
  const v = JSON.parse(info.stdout),
    stream = v.streams?.[0]
  const rotated = Math.abs(Number(stream?.side_data_list?.[0]?.rotation) || 0) % 180 === 90
  if (!stream?.width || !stream.height || !(Number(v.format?.duration) > 0))
    throw new Problem('无法核实视频方向与时长')
  return {
    duration: Number(v.format.duration),
    portrait: rotated ? stream.width >= stream.height : stream.height >= stream.width,
  }
}
export async function youtube({ net, auth, account, d, files, begin, record }: Context) {
  const { file } = files[0]
  const init = json({
    snippet: { title: d.title, description: d.text },
    status: {
      privacyStatus: d.privacy,
      selfDeclaredMadeForKids: d.children,
      containsSyntheticMedia: d.ai,
    },
  })
  const r = await net.raw(
    'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
    {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        'X-Upload-Content-Length': String(file.size),
        'X-Upload-Content-Type': file.type,
      },
    },
    auth.token,
  )
  const u = new URL(required(r.headers.get('location'), '上传地址'))
  if (!/(^|\.)googleapis\.com$/.test(u.hostname)) throw new Problem('YouTube 返回了异常上传地址')
  begin()
  const result = await net.data(u.href, auth.token, {
    method: 'PUT',
    headers: { 'Content-Type': file.type },
    body: file,
  })
  const id = required(result.id)
  if (result.snippet?.channelId !== account.id) throw new Problem('上传回执的频道与原账号不匹配')
  record(
    id,
    (d.format === 'short' ? 'https://www.youtube.com/shorts/' : 'https://www.youtube.com/watch?v=') +
      enc(id),
  )
  return videoStatus(result)
}
function videoStatus(v: any): Outcome {
  switch (v.status?.uploadStatus) {
    case 'processed':
      return {
        state: 'accepted',
        message: '视频已处理，实际可见范围为 ' + v.status.privacyStatus + '，视频分类以 YouTube 为准',
      }
    case 'failed':
    case 'rejected':
    case 'deleted':
      return { state: 'rejected', message: '视频处理失败、被拒绝或已删除' }
    default:
      return pending
  }
}
export async function tiktok({ net, auth, d, files, begin, record }: Context) {
  const photo = d.format === 'gallery'
  const postInfo = {
    title: photo ? d.title : d.text,
    privacy_level: d.privacy,
    disable_comment: !d.comments,
    brand_content_toggle: d.brand === 'paid',
    brand_organic_toggle: d.brand === 'self',
    is_aigc: d.ai,
    ...(photo
      ? { description: d.text, auto_add_music: false }
      : { disable_duet: !d.duet, disable_stitch: !d.stitch }),
  }
  const url =
    tik + 'post/publish/' + (photo ? 'content/init/' : d.inbox ? 'inbox/video/init/' : 'video/init/')
  const file = files[0]?.file
  const chunk = photo ? 0 : Math.min(10 * 1024 ** 2, file.size)
  const count = photo ? 0 : Math.floor(file.size / chunk)
  const source_info = photo
    ? { source: 'PULL_FROM_URL', photo_images: d.assets.map((x) => x.url), photo_cover_index: 0 }
    : { source: 'FILE_UPLOAD', video_size: file.size, chunk_size: chunk, total_chunk_count: count }
  const params = photo
    ? { post_mode: d.inbox ? 'MEDIA_UPLOAD' : 'DIRECT_POST', media_type: 'PHOTO' }
    : {}
  begin()
  const r = await net.data(
    url,
    auth.token,
    json({ ...params, source_info, post_info: d.inbox ? undefined : postInfo }),
  )
  const id = required(r.data?.publish_id, 'TikTok 任务编号')
  record(id)
  if (!photo) {
    const address = required(r.data.upload_url, '视频上传地址')
    for (let i = 0; i < count; i++) {
      const start = i * chunk,
        end = i === count - 1 ? file.size : start + chunk
      const res = await net.raw(address, {
        method: 'PUT',
        headers: {
          'Content-Type': file.type,
          'Content-Range': 'bytes ' + start + '-' + (end - 1) + '/' + file.size,
        },
        body: file.slice(start, end),
      })
      if (res.status !== (end === file.size ? 201 : 206)) throw new Problem('TikTok 尚未确认视频分片')
    }
  }
  return pending
}
export async function queryStatus(
  net: Http,
  p: string,
  token: string,
  id: string,
  account: Identity,
): Promise<Outcome> {
  if (p === 'tiktok') {
    const r = await net.data(tik + 'post/publish/status/fetch/', token, json({ publish_id: id }))
    switch (r.data?.status) {
      case 'SEND_TO_USER_INBOX':
        return { state: 'drafted', message: '已进入 TikTok 收件箱，需在客户端完成' }
      case 'PUBLISH_COMPLETE':
        return accepted
      case 'FAILED':
        return { state: 'rejected', message: 'TikTok 处理失败，请在平台查看原因' }
      default:
        return pending
    }
  }
  if (p === 'youtube') {
    const r = await net.data(
      'https://www.googleapis.com/youtube/v3/videos?part=snippet,status&id=' + enc(id),
      token,
    )
    const v = r.items?.[0]
    if (v?.id !== id || v.snippet?.channelId !== account.id)
      throw new Problem('未查到与原账号匹配的视频')
    return videoStatus(v)
  }
  if (p === 'googlebusiness' && id.startsWith(account.id + '/localPosts/')) {
    const r = await net.data('https://mybusiness.googleapis.com/v4/' + id, token)
    if (r.name !== id) throw new Problem('未取得匹配的商家帖子')
    return r.state === 'LIVE'
      ? accepted
      : r.state === 'REJECTED'
        ? { state: 'rejected', message: '商家动态被拒绝' }
        : pending
  }
  throw new Problem('此目标无待查询的远端任务')
}
