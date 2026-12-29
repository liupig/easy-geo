import { useEffect, useState } from 'react'
import { ChevronRight, Folder, FolderPlus, RefreshCw } from 'lucide-react'
import type { Listing } from '../../src/baidu/files.ts'
import { api } from './api.ts'
import { askText } from './Flow.tsx'
import { Panel, useTask } from './ui.tsx'

export const driveRoot = '我的应用数据/bdpan'
export type Target = 'drive' | 'open' | 'oauth'
const roots = { drive: driveRoot, open: '其他授权目录', oauth: '授权网盘' }
export const displayFolder = (path: string, target: Target = 'drive') =>
  roots[target] + (path ? '/' + path : '')
export const browsePath = (path: string, target: Target) =>
  path && target !== 'drive' ? '/' + path : path

// Only strip a root when it is a complete path segment.
export function folderInput(value: string, target: Target) {
  let path = value
    .trim()
    .replaceAll('\\', '/')
    .replace(/^\/+|\/+$/g, '')
  const prefixes = target === 'drive' ? [driveRoot, 'apps/bdpan'] : [roots[target]]
  for (const root of prefixes) {
    if (path === root || path.startsWith(root + '/')) {
      path = path.slice(root.length + 1)
      break
    }
  }
  if (
    path.startsWith('-') ||
    (path && path.split('/').some((part) => !part || part === '.' || part === '..')) ||
    /[:*?"<>|\x00-\x1f]|%(?:2e|2f|5c|25)/i.test(path)
  )
    throw Error('请填写有效的网盘目录，例如「成片/本周」。')
  return path
}

export function FolderAddress({
  target,
  disabled,
  visit,
}: {
  target: Target
  disabled: boolean
  visit: (value: string) => void
}) {
  const [value, setValue] = useState('')
  return (
    <form
      className="bd-address"
      onSubmit={(e) => {
        e.preventDefault()
        if (!disabled && value.trim()) visit(value)
      }}
    >
      <Folder size={17} />
      <input
        aria-label="网盘目录路径"
        autoComplete="off"
        disabled={disabled}
        maxLength={2048}
        placeholder={
          target === 'drive' ? '输入应用目录下的路径，如 成片/本周' : '输入授权路径，如 /成片/本周'
        }
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <button disabled={disabled || !value.trim()} type="submit">
        打开目录
      </button>
    </form>
  )
}

export async function newFolder(folder: string, target: Target, grantId?: string) {
  const name = (
    await askText('在「' + displayFolder(folder, target) + '」中新建文件夹，请输入名称。', '')
  )?.trim()
  if (!name) return
  if (
    name === '.' ||
    /[\\/:*?"<>|\x00-\x1f]|\.$|%(?:2e|2f|5c|25)/i.test(name) ||
    (!folder && name.startsWith('-'))
  )
    throw Error('请使用有效的文件夹名称，不要输入路径。')
  return (
    await api<{ path: string }>('baidu/mkdir', 'POST', { folder, name, target, grantId, confirm: true })
  ).path
}

export function FolderTrail({
  path,
  target,
  disabled,
  open,
}: {
  path: string
  target: Target
  disabled: boolean
  open: (path: string) => void
}) {
  const parts = path ? path.split('/') : []
  return (
    <div className="bd-trail" aria-label="当前目录">
      {[displayFolder('', target), ...parts].map((name, i) => (
        <span key={i}>
          {i > 0 && <ChevronRight size={14} />}
          {i === parts.length ? (
            <b>{name}</b>
          ) : (
            <button disabled={disabled} onClick={() => open(parts.slice(0, i).join('/'))}>
              {name}
            </button>
          )}
        </span>
      ))}
    </div>
  )
}

export function BaiduFolders({
  initial,
  target,
  grantId,
  select,
  close,
}: {
  initial: string
  target: Target
  grantId?: string
  select: (path: string) => void
  close: () => void
}) {
  const task = useTask()
  const [current, setCurrent] = useState<{ path: string; page: number; list: Listing }>()
  const path = current?.path ?? initial
  async function load(next: string, page = 1) {
    const list = await api<Listing>('baidu/list', 'POST', {
      source: target,
      grantId,
      path: browsePath(next, target),
      page,
      foldersOnly: true,
    })
    setCurrent({ path: next, page, list })
  }
  const visit = (next: string, page = 1) => void task.run(() => load(next, page))
  useEffect(() => {
    visit(initial)
  }, [])
  return (
    <Panel title="选择上传文件夹" close={close}>
      <div className="ws-stack bd-drive">
        <small>
          {target === 'drive'
            ? '正在选择应用目录下的上传位置。需要其他位置时，请切换到「我的网盘」。'
            : '请选择已授权且允许写入的文件夹。确认后，新上传的文件会保存在这里。'}
        </small>
        <FolderAddress
          key={path}
          target={target}
          disabled={task.busy}
          visit={(value) => void task.run(() => load(folderInput(value, target)))}
        />
        <div className="ws-between">
          <FolderTrail target={target} path={path} disabled={task.busy} open={visit} />
          <div className="ws-row">
            {path && (
              <button disabled={task.busy} onClick={() => visit(path.split('/').slice(0, -1).join('/'))}>
                上一级
              </button>
            )}
            <button disabled={task.busy} onClick={() => visit(path, current?.page)}>
              <RefreshCw size={14} />
              刷新
            </button>
            <button
              disabled={!current || current.list.virtual || task.busy}
              onClick={() =>
                void task.run(async () => {
                  const child = await newFolder(path, target, grantId)
                  if (child) await load(child)
                })
              }
            >
              <FolderPlus size={16} />
              新建文件夹
            </button>
          </div>
        </div>
        {task.notice}
        {current && (
          <>
            <div className="bd-list">
              {!current.list.items.length && <p>这里没有子文件夹，可新建文件夹或直接选择当前目录。</p>}
              {current.list.items.map((item) => (
                <button
                  key={item.key}
                  disabled={task.busy}
                  onClick={() => visit(item.path.replace(/^\//, ''))}
                >
                  <Folder className="bd-file-icon folder" size={18} />
                  <span>{item.name}</span>
                  <ChevronRight size={16} />
                </button>
              ))}
            </div>
            {(current.page > 1 || current.list.more) && (
              <div className="ws-row">
                <button
                  disabled={task.busy || current.page === 1}
                  onClick={() => visit(path, current.page - 1)}
                >
                  上一页
                </button>
                <small>第 {current.page} 页</small>
                <button
                  disabled={task.busy || !current.list.more}
                  onClick={() => visit(path, current.page + 1)}
                >
                  下一页
                </button>
              </div>
            )}
          </>
        )}
        <div className="ws-between bd-target">
          <div>
            <small>{current?.list.virtual ? '请进入已授权的文件夹' : '将上传到'}</small>
            <b>{displayFolder(path, target)}</b>
          </div>
          <button
            className="ws-cta"
            disabled={!current || current.list.virtual || task.busy}
            onClick={() => select(path)}
          >
            选择此文件夹
          </button>
        </div>
      </div>
    </Panel>
  )
}
