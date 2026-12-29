import { realpathSync, statSync } from 'node:fs'
import { resolve, relative, isAbsolute, sep } from 'node:path'
import { createInterface } from 'node:readline'
import { randomUUID } from 'node:crypto'

const kind = { type: 'string', enum: ['video', 'photo', 'article', 'post'] }
const str = { type: 'string', minLength: 1 }
const draft = {
  type: 'object',
  description:
    '准备好的稿件，包含 kind、platforms、title、body、tags、media 和平台选项。用 geo_options 查字段。',
  properties: {
    kind,
    platforms: { type: 'array', items: str, minItems: 1 },
    media: { type: 'array', items: str },
    title: { type: 'string' },
    body: { type: 'string' },
    tags: { type: 'array', items: str },
    variants: { type: 'object' },
  },
  required: ['kind', 'platforms'],
  additionalProperties: true,
}
const tool = (name, description, properties, required = [], readOnlyHint = true, external = false) => ({
  name,
  description,
  inputSchema: { type: 'object', properties, required, additionalProperties: false },
  annotations: {
    readOnlyHint,
    destructiveHint: external,
    idempotentHint: readOnlyHint || external,
    openWorldHint: external,
  },
})
const drive = {
  target: {
    type: 'string',
    enum: ['drive', 'oauth', 'open'],
    description: 'drive 为我的应用数据/bdpan，oauth 为用户授权目录，open 为手动令牌。默认 drive。',
  },
  grantId: { ...str, description: '使用 oauth 时可传入 geo_baidu_status 返回的授权编号。' },
}
const confirmed = { type: 'boolean', const: true }
function driveTool(action, description, properties, required = []) {
  const readOnly = !required.length
  const spec = tool('geo_baidu_' + action, description, properties, required, readOnly)
  spec.annotations.openWorldHint = true
  return spec
}
const tools = [
  driveTool('status', '查询百度网盘连接状态与授权目录，不返回令牌。', {}),
  driveTool('list', '浏览百度网盘目录。省略 path 从根目录开始，more 为真时可继续翻页。', {
    ...drive,
    path: str,
    page: { type: 'integer', minimum: 1, maximum: 10000 },
  }),
  driveTool(
    'upload',
    '用户明确要求上传到百度网盘时，将配置目录内的文件或整个文件夹递归上传到 folder，省略 folder 表示根目录。保留原名，自动创建目录，不覆盖。',
    {
      ...drive,
      localPath: str,
      folder: str,
      confirmed,
    },
    ['localPath', 'confirmed'],
  ),
  driveTool(
    'download',
    '从百度网盘下载文件或整个文件夹到配置目录内的 localDir，保留原名，不覆盖，不投稿。',
    {
      ...drive,
      remotePath: str,
      localDir: str,
      confirmed,
    },
    ['remotePath', 'localDir', 'confirmed'],
  ),
  tool('geo_platforms', '查看可用平台、投稿类型和默认账号连接状态。', { kind }),
  tool(
    'geo_options',
    '查询目标平台接受的字段、必填项、枚举、字数和提交方式。',
    { kind, platform: str },
    ['kind', 'platform'],
  ),
  tool(
    'geo_upload',
    '将指定目录内的 MP4、MOV、PNG 或 JPG 文件复制到本机 Easy GEO，返回素材 ID，不能触发投稿。',
    { path: str },
    ['path'],
    false,
  ),
  tool(
    'geo_import_markdown',
    '把目录内的 Markdown 及其引用的本地图片导入本机。返回可补齐 platforms 的稿件，不投稿。',
    { path: str, kind: { type: 'string', enum: ['article', 'photo'] } },
    ['path'],
    false,
  ),
  tool(
    'geo_check',
    '预检并返回每个平台的最终内容、重复记录和提交方式。无错误时给出本次预检的 requestId。',
    { draft },
    ['draft'],
  ),
  tool(
    'geo_submit',
    '真实提交预检时的整份定稿。仅限用户明确授权向这些平台提交时调用，公众号会存草稿。重试必须使用同一个 requestId。',
    { requestId: str, confirmed: { type: 'boolean', const: true } },
    ['requestId', 'confirmed'],
    false,
    true,
  ),
  tool('geo_status', '查询任务和各目标平台的回执。unknown 需人工核实，禁止自动重发。', { jobId: str }, [
    'jobId',
  ]),
  tool('geo_recent', '列出最近 10 次任务及平台状态，不返回正文。', {}),
]
function inside(root, value, pattern) {
  if (typeof value !== 'string' || !pattern.test(value) || /^([\\/]{2}|[a-z]+:\/\/)/i.test(value))
    throw Error('请选择支持的本地文件')
  const base = realpathSync(root)
  const check = (file) => {
    const part = relative(base, file)
    if (!part || part === '..' || part.startsWith('..' + sep) || isAbsolute(part))
      throw Error('文件超出配置的上传目录')
    return file
  }
  const file = check(realpathSync(check(resolve(base, value))))
  if (!pattern.test(file) || !statSync(file).isFile()) throw Error('文件格式无效')
  return file
}
function localTransferPath(root, value) {
  if (typeof value !== 'string' || !value.trim() || /^([\\/]{2}|[a-z]+:\/\/)/i.test(value))
    throw Error('请指定配置目录内的本地路径')
  const base = realpathSync(root)
  const path = resolve(base, value)
  const part = relative(base, path)
  if (part === '..' || part.startsWith('..' + sep) || isAbsolute(part)) throw Error('路径超出配置目录')
  // The service checks each filesystem component, including junctions, before reading or writing.
  return path
}
const record = (v) => !!v && typeof v === 'object' && !Array.isArray(v)

export async function serve({ request, summary, upload, importMarkdown, baidu, root }) {
  // Keep the checked payload in this stdio process. A caller cannot swap the targets at submission.
  const prepared = new Map()
  async function invoke(name, args) {
    const spec = tools.find((t) => t.name === name)
    if (
      !spec ||
      !record(args) ||
      Object.keys(args).some((k) => !Object.hasOwn(spec.inputSchema.properties, k)) ||
      spec.inputSchema.required.some((k) => !Object.hasOwn(args, k))
    )
      throw Error('未知工具或参数不完整')
    const { kind: k, platform, path, jobId, requestId } = args
    if (k !== undefined && !kind.enum.includes(k)) throw Error('无效的投稿类型')
    switch (name) {
      case 'geo_platforms': {
        const { platforms, accounts } = await request('platforms' + (k ? '?kind=' + k : ''))
        return platforms.map(({ id, name, kinds, modes, provider }) => ({
          id,
          name,
          kinds,
          modes,
          provider,
          state: accounts.find((a) => a.id === id)?.state ?? 'offline',
        }))
      }
      case 'geo_options':
        if (typeof platform !== 'string' || !k) throw Error('请选择平台和类型')
        return request('options?' + new URLSearchParams({ kind: k, platform }))
      case 'geo_baidu_status':
        return baidu('status')
      case 'geo_baidu_list':
        return baidu('list', args)
      case 'geo_baidu_upload':
      case 'geo_baidu_download': {
        if (args.confirmed !== true) throw Error('需要用户明确授权传输')
        if (name === 'geo_baidu_upload')
          return baidu('upload', { ...args, localPath: localTransferPath(root, args.localPath) })
        return baidu('download', { ...args, localDir: localTransferPath(root, args.localDir) })
      }
      case 'geo_upload':
        return { ...(await upload(inside(root, path, /\.(mp4|mov|jpe?g|png)$/i))), submitted: false }
      case 'geo_import_markdown':
        if (k && !['article', 'photo'].includes(k)) throw Error('Markdown 只支持文章和图文')
        return importMarkdown(inside(root, path, /\.(md|mdown|markdown)$/i), k || 'article', root)
      case 'geo_check': {
        if (!record(args.draft)) throw Error('缺少稿件')
        const result = await request('check', 'POST', args.draft)
        if (!result.ok || result.duplicates.length) return { ...result, submitted: false }
        if (!result.snapshot) throw Error('请升级本机 Easy GEO 服务后再预检')
        const key = randomUUID()
        if (prepared.size >= 20) prepared.delete(prepared.keys().next().value)
        prepared.set(key, { draft: args.draft, snapshot: result.snapshot, at: Date.now() })
        return { ...result, requestId: key, submitted: false }
      }
      case 'geo_submit': {
        if (args.confirmed !== true) throw Error('需要用户明确授权提交')
        const entry = prepared.get(requestId)
        if (!entry || Date.now() - entry.at > 1800000)
          throw Error('预检已过期，请先查看最近任务并重新预检')
        return summary(await request('jobs', 'POST', entry.draft, requestId, entry.snapshot))
      }
      case 'geo_status':
        if (typeof jobId !== 'string' || !/^[0-9a-f-]{36}$/i.test(jobId)) throw Error('任务 ID 无效')
        return summary(await request('jobs/' + jobId))
      case 'geo_recent':
        return (await request('jobs?limit=10')).map(summary)
    }
  }
  const send = (data) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...data }) + '\n')
  const error = (id, code, message) => send({ id, error: { code, message } })
  const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
  let initialized = false
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity })
  for await (const line of lines) {
    let msg
    try {
      msg = JSON.parse(line)
    } catch {
      error(null, -32700, 'Parse error')
      continue
    }
    if (!record(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      error(null, -32600, 'Invalid request')
      continue
    }
    const { method, id, params } = msg
    if (id === undefined) continue
    if (method === 'initialize') {
      initialized = true
      send({
        id,
        result: {
          protocolVersion: versions.includes(params?.protocolVersion)
            ? params.protocolVersion
            : versions[0],
          capabilities: { tools: {} },
          serverInfo: { name: 'easy-geo', version: '1.0.0' },
          instructions:
            'geo_upload 只导入本机。网盘传输须由用户指定，使用 geo_baidu_upload 或 geo_baidu_download。路径限配置目录内。明确授权发布后才能调用 geo_submit。',
        },
      })
    } else if (method === 'ping') send({ id, result: {} })
    else if (!initialized) error(id, -32600, 'Initialize first')
    else if (method === 'tools/list') send({ id, result: { tools } })
    else if (method === 'tools/call') {
      if (!tools.some((t) => t.name === params?.name)) {
        error(id, -32602, 'Unknown tool')
        continue
      }
      try {
        const data = await invoke(params.name, params.arguments ?? {})
        send({ id, result: { content: [{ type: 'text', text: JSON.stringify(data) }] } })
      } catch (e) {
        const message =
          (e.cause?.code ?? e.code) === 'ECONNREFUSED'
            ? '请先启动 Easy GEO 本机服务'
            : e.code
              ? '请检查文件目录和本机服务状态。传输中断时请先核实目标目录。'
              : e.message
        send({ id, result: { isError: true, content: [{ type: 'text', text: message }] } })
      }
    } else error(id, -32601, 'Method not found')
  }
}
