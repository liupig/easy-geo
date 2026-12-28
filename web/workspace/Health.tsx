import { askText } from './Flow.tsx'
import { useState } from 'react'
import type { Profile } from '../../src/workspace/contracts.ts'
import type { Overview } from '../../src/direct/catalog.ts'
import { site } from '../../src/shared.ts'
import { api } from './api.ts'
import { useData, useTask, when } from './ui.tsx'
type Status = Profile & { observed: string; note: string; alerts: string[] }
export function Health({ direct, refresh }: { direct: Overview; refresh: () => Promise<void> }) {
  const { data, error, reload } = useData<Status[]>('account-health', [], 15000),
    t = useTask(),
    [filter, alerts] = useState(false)
  const warnings = data.filter((a) => a.alerts.length)
  const [checked, check] = useState<Record<string, string>>({})
  const links = direct.connections.map((c) => ({
    ...c,
    alerts: direct.results.filter(
      (r) =>
        r.network === c.network &&
        r.label === c.identity.label &&
        (['unknown', 'partial', 'manual'].includes(r.state) ||
          (r.updated > Date.now() - 86400000 && ['rejected', 'failed'].includes(r.state))),
    ),
  }))
  const count =
    warnings.length +
    links.filter((l) => l.alerts.length || checked[l.generation] === '连接核验失败').length
  return (
    <details className="ws ws-box ws-pad">
      <summary>
        账号健康 · {data.length + direct.connections.length} 个账号 ·{' '}
        {count ? count + ' 个需关注' : '暂无异常提醒'}
      </summary>
      <div className="ws-stack">
        {t.notice}
        {error}
        <label className="ws-check">
          <input type="checkbox" checked={filter} onChange={(e) => alerts(e.target.checked)} />
          仅看异常
        </label>
        {(filter ? warnings : data).map((a) => (
          <div key={a.id} className="ws-box ws-between">
            <div>
              <b>
                {site(a.platform).name} · {a.label}
              </b>
              <p>
                {a.observed ? '站点身份 · ' + a.observed : '未读取到站点身份'}
                {a.note ? ' · 人工备注 ' + a.note : ''}
              </p>
              <small>连接更新于 {when(a.updated)}</small>
              {a.alerts.length > 0 ? (
                <div className="ws-alert">{a.alerts.join(' · ')}</div>
              ) : (
                <p>连接正常</p>
              )}
            </div>
            {a.state === 'connected' && (
              <div className="ws-row">
                <button
                  disabled={t.busy}
                  onClick={async () => {
                    const note = await askText('填写人工核对的账号昵称或编号', a.note)
                    if (note !== null)
                      void t.run(async () => {
                        await api('account-health/label', 'POST', {
                          platform: a.platform,
                          profile: a.id,
                          note,
                        })
                        await reload()
                      })
                  }}
                >
                  身份备注
                </button>
                <button
                  disabled={t.busy}
                  onClick={() =>
                    t.run(async () => {
                      await api((a.primary ? 'platforms/' : 'accounts/') + a.id + '/verify', 'POST')
                      await Promise.all([reload(), refresh()])
                    })
                  }
                >
                  核验连接
                </button>
              </div>
            )}
          </div>
        ))}
        {links
          .filter(
            (c) =>
              !filter || c.needsLogin || c.alerts.length || checked[c.generation] === '连接核验失败',
          )
          .map((c) => (
            <div className="ws-box" key={c.generation}>
              <b>
                {site(c.network).name} · {c.identity.label}
              </b>
              <p>
                海外直连 · {c.mode === 'api' ? 'API' : '浏览器'} · {c.identity.id}
              </p>
              <small>
                {c.needsLogin ? '需重新登录原频道' : checked[c.generation] || '已绑定 · 未核验'}
              </small>
              {!!c.alerts.length && (
                <div className="ws-alert">{c.alerts.length} 条直连投稿需关注，请查看海外直连记录。</div>
              )}
              <button
                disabled={t.busy}
                onClick={() =>
                  t.run(async () => {
                    try {
                      await api('direct/' + c.network + '/verify', 'POST', {
                        mode: c.mode,
                        generation: c.generation,
                      })
                      check((v) => ({ ...v, [c.generation]: '最近核验通过 · ' + when(Date.now()) }))
                    } catch (e) {
                      check((v) => ({ ...v, [c.generation]: '连接核验失败' }))
                      throw e
                    }
                  })
                }
              >
                核验直连身份
              </button>
            </div>
          ))}
        {!data.length && !direct.connections.length && <p>暂无已连接账号</p>}
      </div>
    </details>
  )
}
