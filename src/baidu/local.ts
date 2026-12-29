import { constants } from 'node:fs'
import { copyFile, lstat, mkdir, mkdtemp, readdir, realpath, rename, rm } from 'node:fs/promises'
import { basename, isAbsolute, join, parse, relative, resolve, sep } from 'node:path'
import { Problem } from '../workspace/errors.ts'
import { childPath, folderName, folderPath, type Entry, type Listing } from './files.ts'

type Remote = {
  target: 'drive' | 'oauth' | 'open'
  list: (path: string, page: number) => Promise<Listing>
  mkdir: (path: string) => Promise<void>
  upload: (local: string, path: string, size: number) => Promise<void>
  download: (entry: Entry, local: string) => Promise<void>
}

function safeName(name: string) {
  if (
    !folderName.safeParse(name).success ||
    /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(\s*\.|$)/i.test(name)
  )
    throw new Problem('文件或目录名无法安全保存，请先更名')
  return name
}
function remoteChild(parent: string, name: string) {
  const path = childPath(parent, safeName(name))
  if (!folderPath.safeParse(path).success) throw new Problem('网盘路径无效或过长')
  return path
}
function contains(root: string, child: string) {
  const rest = relative(root, child)
  return rest !== '..' && !rest.startsWith('..' + sep) && !isAbsolute(rest)
}
async function stat(path: string) {
  const info = await lstat(path).catch((e) => {
    if (e.code !== 'ENOENT') throw new Problem('无法访问本地路径，请检查权限')
    return undefined
  })
  if (info?.isSymbolicLink()) throw new Problem('不支持符号链接或目录联接')
  return info
}

// Inspect each existing component before creating a directory or following a path.
async function localPath(value: string, privateDir: string, create: boolean) {
  if (
    !isAbsolute(value) ||
    /^[\\/]{2}/.test(value) ||
    value.includes('\0') ||
    (process.platform === 'win32' && !/^[a-z]:[\\/][^:]*$/i.test(value))
  )
    throw new Problem('请指定本机绝对路径')
  const path = resolve(value)
  const root = parse(path).root
  if (!create && root === path) throw new Problem('请指定文件或文件夹，不支持上传整个磁盘')
  const secret = await realpath(privateDir)
  if (contains(secret, path)) throw new Problem('禁止传输 Easy GEO 的本机数据目录')
  let current = root
  for (const component of path.slice(root.length).split(sep).filter(Boolean)) {
    if (process.platform === 'win32' && /[. ]$/.test(component)) throw new Problem('本地路径无效')
    current = join(current, component)
    const info = await stat(current)
    if (!info && create) await mkdir(current, { mode: 0o700 })
    else if (!info || (create && !info.isDirectory()))
      throw new Problem('本地文件或目录不存在或类型不符')
  }
  const actual = await realpath(path)
  if (contains(secret, actual) || (!create && contains(actual, secret)))
    throw new Problem('禁止传输 Easy GEO 的本机数据目录')
  return actual
}

export function localTransfers(privateDir: string, remote: Remote) {
  const counts = { files: 0, folders: 0, bytes: 0 }
  async function* entries(path: string) {
    const seen = new Set<string>()
    for (let page = 1; page <= 10000; page++) {
      const listing = await remote.list(path, page)
      for (const item of listing.items) {
        if (seen.has(item.name)) throw new Problem('网盘列表重复，请刷新后重试', 409)
        seen.add(item.name)
        yield item
      }
      if (!listing.more) return
    }
    throw new Problem('网盘目录页数超限，请选择更小的目录', 413)
  }
  async function find(parent: string, name: string) {
    for await (const entry of entries(parent)) if (entry.name === name) return entry
  }

  async function upload(value: string, folder: string) {
    const local = await localPath(value, privateDir, false)
    const path = remoteChild(folder, basename(local))
    const plan: { file: string; path: string; size: number; dir: boolean }[] = []
    // Validate the whole tree before the first network write, including empty directories.
    async function scan(file: string, path: string) {
      const info = await stat(file)
      if (!info || (!info.isDirectory() && !info.isFile())) throw new Problem('仅支持普通文件和文件夹')
      if (remote.target === 'drive' && info.isFile() && info.size === 0)
        throw new Problem(
          'bdpan 不支持上传 0 字节文件「' + path + '」。本次尚未写入网盘，请先移出空文件。',
          422,
        )
      plan.push({ file, path, size: info.size, dir: info.isDirectory() })
      if (info.isDirectory()) {
        for (const name of await readdir(file)) await scan(join(file, name), remoteChild(path, name))
      }
    }
    await scan(local, path)
    let parent = ''
    for (const name of folder ? folder.split('/') : []) {
      const found = await find(parent, name)
      parent = childPath(parent, name)
      if (!found) await remote.mkdir(parent)
      else if (!found.dir) throw new Problem('网盘目标路径中有同名文件', 409)
    }
    if (await find(folder, basename(local)))
      throw new Problem('网盘已存在同名文件或目录，请更名或更换目标目录', 409)
    for (const item of plan) {
      const info = await stat(item.file)
      if (
        !info ||
        !contains(local, await realpath(item.file)) ||
        (item.dir ? !info.isDirectory() : !info.isFile() || info.size !== item.size)
      )
        throw new Problem('本地内容已变化，请先核对网盘中已上传的文件', 409)
      if (item.dir) {
        await remote.mkdir(item.path)
        counts.folders++
      } else {
        await remote.upload(item.file, item.path, item.size)
        counts.files++
        counts.bytes += item.size
      }
    }
    return { localPath: local, remotePath: path, ...counts, submitted: false }
  }

  async function download(path: string, value: string) {
    const name = safeName(path.split('/').at(-1)!)
    const entry = await find(path.split('/').slice(0, -1).join('/'), name)
    if (!entry) throw new Problem('在所选网盘目录中找不到文件或文件夹', 404)
    const dir = await localPath(value, privateDir, true)
    const dest = join(dir, name)
    const conflict = () => new Problem('本机已有同名文件或目录，请更换下载位置', 409)
    if (await stat(dest)) throw conflict()
    const temp = await mkdtemp(join(dir, '.easy-geo-'))
    const staged = join(temp, 'data')
    async function save(item: Entry, path: string, file: string) {
      if (await stat(file)) throw conflict()
      if (item.dir) {
        await mkdir(file, { mode: 0o700 })
        counts.folders++
        for await (const child of entries(path))
          await save(child, remoteChild(path, child.name), join(file, child.name))
      } else {
        await remote.download(item, file)
        const info = await stat(file)
        if (!info?.isFile() || info.size !== item.size) throw new Problem('下载文件不完整，请重试', 502)
        counts.files++
        counts.bytes += info.size
      }
    }
    try {
      await save(entry, path, staged)
      if (await stat(dest)) throw conflict()
      if (entry.dir) await rename(staged, dest)
      else await copyFile(staged, dest, constants.COPYFILE_EXCL)
      return { localPath: dest, remotePath: path, ...counts, submitted: false }
    } finally {
      await rm(temp, { recursive: true, force: true })
    }
  }
  return { upload, download }
}
