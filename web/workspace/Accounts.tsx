import { approve } from './Flow.tsx'
import { useState } from 'react'
import { catalog, site, type Platform } from '../../src/shared.ts'
import type { Group, Profile } from '../../src/workspace/contracts.ts'
import { BufferConnection } from '../BufferConnection.tsx'
import { ArticleConnection } from '../ArticleConnection.tsx'
import type { Network } from '../../src/direct/catalog.ts'
import { api } from './api.ts'
import { Panel, useData, useTask } from './ui.tsx'
export type Accounts = { profiles: Profile[]; groups: Group[] }
export const emptyAccounts: Accounts = { profiles: [], groups: [] }
export function Profiles({ close, direct }: { close: () => void; direct: (p: Network) => void }) {
  const list = useData<Accounts>('accounts', emptyAccounts),
    t = useTask()
  const [p, pick] = useState<Platform>('douyin'),
    [label, rename] = useState(''),
    [buffer, connect] = useState(false)
  const [group, edit] = useState<Group>({ name: '', members: [], id: '' })
  async function create(connection?: unknown) {
    list.set(
      await api<Accounts>('accounts', 'POST', {
        platform: p,
        label,
        ...(site(p).provider === 'articleApi' ? { article: connection } : { connection }),
      }),
    )
    rename('')
  }
  function reset() {
    edit({ id: '', members: [], name: '' })
  }
  return (
    <Panel title="多账号与分组" close={close}>
      {list.error}
      {t.notice}
      <div className="account-intro">
        <h3>添加同平台账号</h3>
        <small>每次登录都会单独保存。选择账号组成分组，发布时可以分别设置稿件和时间。</small>
      </div>
      <div className="ws-row">
        <select aria-label="平台" value={p} onChange={(e) => pick(e.target.value as Platform)}>
          {catalog.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
        {site(p).provider === 'buffer' && (
          <button className="ws-cta" onClick={() => direct(p as Network)}>
            管理直连账号
          </button>
        )}
        {p !== 'x' && (
          <>
            <input
              aria-label="账号备注"
              placeholder="账号备注"
              value={label}
              onChange={(e) => rename(e.target.value)}
            />
            <button
              className="ws-cta"
              disabled={t.busy || !label.trim()}
              onClick={() => (site(p).provider !== 'browser' ? connect(true) : t.run(() => create()))}
            >
              {site(p).provider === 'buffer' ? '新增 Buffer 渠道' : '新增账号'}
            </button>
          </>
        )}
      </div>
      {buffer && site(p).provider === 'articleApi' && (
        <ArticleConnection id={p} close={() => connect(false)} connect={create} />
      )}
      {buffer && site(p).provider === 'buffer' && (
        <BufferConnection
          id={p}
          close={() => connect(false)}
          list={(token) => api('platforms/' + p + '/channels', 'POST', { token })}
          connect={(token, { channelId, organizationId, board }) =>
            create({ token, channelId, organizationId, board })
          }
        />
      )}
      <h3>选择组内账号 · 已选 {group.members.length} 个</h3>
      <small>分组支持国内账号、文章 API 和 Buffer 渠道。海外直连在投稿时选择身份，分别加入批次。</small>
      {list.data.profiles.map((a) => (
        <div key={a.id} className="ws-between">
          <label className="ws-check">
            <input
              type="checkbox"
              checked={group.members.includes(a.id)}
              onChange={(e) =>
                edit({
                  ...group,
                  members: e.target.checked
                    ? [...group.members, a.id]
                    : group.members.filter((x) => x !== a.id),
                })
              }
            />
            <img className="profile-icon" src={'/icons/' + site(a.platform).icon} alt="" />
            {site(a.platform).name} · {a.label}
            {a.primary ? '（默认）' : a.state === 'expired' ? '（登录过期）' : ''}
          </label>
          {!a.primary && (
            <div className="ws-row">
              <button
                disabled={t.busy}
                onClick={() =>
                  t.run(async () =>
                    list.set(await api<Accounts>('accounts/' + a.id + '/verify', 'POST')),
                  )
                }
              >
                验证
              </button>
              <button
                disabled={t.busy}
                onClick={async () => {
                  if (await approve('断开此账号？已绑定的本机计划将暂停，已提交的远端预约仍可能执行。'))
                    void t.run(async () => {
                      list.set(await api<Accounts>('accounts/' + a.id, 'DELETE'))
                      reset()
                    })
                }}
              >
                断开
              </button>
            </div>
          )}
        </div>
      ))}
      <div className="ws-row">
        <input
          placeholder="分组名称"
          value={group.name}
          onChange={(e) => edit({ ...group, name: e.target.value })}
        />
        <button
          disabled={t.busy || !group.members.length || !group.name.trim()}
          onClick={() =>
            t.run(async () => {
              list.set(
                await api<Accounts>('account-groups', 'POST', { ...group, id: group.id || undefined }),
              )
              reset()
            })
          }
        >
          {group.id ? '更新分组' : '保存分组'}
        </button>
        {group.id && <button onClick={reset}>取消修改</button>}
      </div>
      {list.data.groups.map((g) => (
        <div key={g.id} className="ws-between">
          <b>
            {g.name} · {g.members.length} 个账号
          </b>
          <div className="ws-row">
            <button onClick={() => edit(g)}>编辑</button>
            <button
              onClick={() =>
                t.run(async () => {
                  list.set(await api<Accounts>('account-groups/' + g.id, 'DELETE'))
                  reset()
                })
              }
            >
              移除分组
            </button>
          </div>
        </div>
      ))}
    </Panel>
  )
}
