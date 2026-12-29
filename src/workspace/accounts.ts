import { remember } from './health.ts'
import { articleConnection } from '../article-api/client.ts'
import { z } from 'zod'
import { Expired } from '../platforms/tools.ts'
import { site } from '../catalog.ts'
import { atomic, rows, uid } from './db.ts'
import { Problem } from './errors.ts'
import { label, platform, type Context } from './context.ts'
import type { Group } from './contracts.ts'
export function accountRoutes({ app, queue, store }: Context) {
  const { db, ledger } = store
  const list = () => ({
    profiles: ledger.profiles(),
    groups: rows<Group & { members: string }>(db, 'SELECT * FROM profile_groups').map((g) => ({
      ...g,
      members: JSON.parse(g.members),
    })),
  })
  app.get('/api/accounts', list)
  app.post('/api/account-groups', (req) => {
    const x = z
      .strictObject({ id: z.uuid().optional(), name: label, members: z.array(label).min(1).max(100) })
      .parse(req.body)
    const profiles = ledger.profiles()
    if (x.members.some((id) => !profiles.some((p) => p.id === id && p.state === 'connected')))
      throw new Problem('组内账号不可用')
    const id = x.id ?? uid()
    if (db.prepare('SELECT id FROM profile_groups WHERE name=? AND id<>?').get(x.name, id))
      throw new Problem('已有同名分组')
    db.prepare(
      'INSERT INTO profile_groups VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,members=excluded.members',
    ).run(id, x.name, JSON.stringify([...new Set(x.members)]))
    return list()
  })
  app.delete('/api/account-groups/:id', (req) => {
    db.prepare('DELETE FROM profile_groups WHERE id=?').run(
      z.object({ id: z.uuid() }).parse(req.params).id,
    )
    return list()
  })
  app.post('/api/accounts', async (req) => {
    const x = z
      .strictObject({
        platform,
        label,
        article: articleConnection.optional(),
        connection: z
          .strictObject({
            token: z.string().min(1).max(8192),
            organizationId: label,
            channelId: label,
            board: z.string().max(256).optional(),
          })
          .optional(),
      })
      .parse(req.body)
    const p = x.platform
    if (queue.busy.has(p) || queue.stopping) throw new Problem('平台正在使用中', 409)
    if (db.prepare('SELECT id FROM profiles WHERE platform=? AND label=?').get(p, x.label))
      throw new Problem('同平台账号名不能重复')
    if ((site(p).provider === 'buffer') !== !!x.connection) throw new Problem('账号类型不一致')
    if ((site(p).provider === 'articleApi') !== !!x.article)
      throw new Problem('请选择正确的文章账号类型')
    const id = uid()
    queue.busy.add(p)
    try {
      let observed: string | undefined
      const author = x.article ? await queue.articles.connect(p, x.article) : undefined
      const connection = x.connection ? await queue.buffer.connect(p, x.connection) : author
      const session =
        connection?.session ??
        (await queue.driver.login(p, (v) => {
          observed = v
        }))
      const identity = x.connection
        ? JSON.stringify([x.connection.organizationId, x.connection.channelId, x.connection.board])
        : (author?.identity ?? null)
      if (
        identity &&
        db.prepare('SELECT id FROM profiles WHERE platform=? AND identity=?').get(p, identity)
      )
        throw new Problem('该渠道已连接')
      db.prepare("INSERT INTO profiles VALUES(?,?,?,'connected',?,?,?,?)").run(
        id,
        p,
        x.label,
        session,
        uid(),
        Date.now(),
        identity,
      )
      remember(store, p, id, connection?.label || observed)
      return list()
    } finally {
      queue.busy.delete(p)
      queue.pump()
    }
  })
  app.post('/api/accounts/:id/verify', async (req) => {
    const id = z.object({ id: z.uuid() }).parse(req.params).id
    const p = ledger.profiles().find((x) => x.id === id)?.platform
    if (!p) throw new Problem('账号不存在', 404)
    if (queue.busy.has(p)) throw new Problem('平台忙', 409)
    const a = ledger.account(p, id)
    if (!a.session) throw new Problem('请重新添加账号')
    queue.busy.add(p)
    try {
      if (site(p).provider === 'articleApi') {
        const who = await queue.articles.verify(p, a.session)
        remember(store, p, id, who.label)
        ledger.updateAccount(p, id, a.session)
      } else if (site(p).provider === 'buffer') {
        await queue.buffer.verify(p, a.session)
        ledger.updateAccount(p, id, a.session)
      } else
        ledger.updateAccount(
          p,
          id,
          await queue.driver.verify(p, a.session, (v) => remember(store, p, id, v)),
        )
      return list()
    } catch (e) {
      if (e instanceof Expired) {
        ledger.updateAccount(p, id, null, true)
        return list()
      }
      throw e
    } finally {
      queue.busy.delete(p)
      queue.pump()
    }
  })
  app.delete('/api/accounts/:id', (req) => {
    const id = z.object({ id: z.uuid() }).parse(req.params).id
    const profile = list().profiles.find((p) => p.id === id)
    if (!profile) throw new Problem('没有该账号', 404)
    if (queue.busy.has(profile.platform)) throw new Problem('平台正在使用中', 409)
    atomic(db, () => {
      db.prepare(
        "UPDATE profiles SET session=NULL,generation=NULL,state='offline',identity=NULL,label=id WHERE id=?",
      ).run(id)
      ledger.detach(id)
    })
    return list()
  })
}
