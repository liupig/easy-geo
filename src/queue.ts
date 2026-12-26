import type { Driver } from './browser.ts'
import { resolved, type Platform } from './shared.ts'
import { Expired, StepError } from './platforms/tools.ts'
import { Store, Problem } from './store.ts'

export class Queue {
  busy = new Set<Platform>()
  tasks = new Set<Promise<void>>()
  stopping = false
  constructor(
    public store: Store,
    public driver: Driver,
  ) {}
  private start(p: Platform, action: () => Promise<void>) {
    this.busy.add(p)
    const task = action().finally(() => {
      this.busy.delete(p)
      this.tasks.delete(task)
      this.pump()
    })
    this.tasks.add(task)
  }
  login(p: Platform) {
    if (this.busy.has(p) || this.store.pending().some((t) => t.platform === p))
      throw new Problem('该平台正在使用中', 409)
    if (this.store.account(p).state === 'connected')
      throw new Problem('该平台已登录，切换账号请先断开', 409)
    this.store.setAccount(p, 'opening', '请在浏览器中扫码或使用平台提供的手机号登录')
    this.start(p, async () => {
      try {
        const session = await this.driver.login(p)
        this.store.setAccount(p, 'connected', '', session)
      } catch (e) {
        this.store.setAccount(
          p,
          'offline',
          e instanceof StepError ? e.message : '登录窗口已关闭或登录失败',
        )
      }
    })
  }
  async verify(p: Platform) {
    if (this.busy.has(p) || this.store.pending().some((t) => t.platform === p))
      throw new Problem('该平台正在使用中', 409)
    const a = this.store.account(p)
    if (!a.session || a.state !== 'connected') throw new Problem('请先登录该平台')
    this.busy.add(p)
    try {
      this.store.refresh(p, await this.driver.verify(p, a.session))
    } catch (e) {
      if (e instanceof Expired) this.store.setAccount(p, 'expired', e.message)
      else throw new Problem(e instanceof StepError ? e.message : '登录检测暂时不可用', 502)
    } finally {
      this.busy.delete(p)
      this.pump()
    }
    return this.store.accounts().find((x) => x.id === p)!
  }
  logout(p: Platform) {
    if (this.busy.has(p) || this.store.pending().some((t) => t.platform === p))
      throw new Problem('请等待该平台任务结束', 409)
    this.store.setAccount(p, 'offline')
  }
  pump() {
    if (this.stopping) return
    for (const { job, platform: p, generation } of this.store.pending()) {
      if (this.busy.size >= 3) break
      if (this.busy.has(p)) continue
      const a = this.store.account(p)
      if (!a.session || a.state !== 'connected' || generation !== a.generation) {
        this.store.mark(job, p, 'expired', '账号已过期或变更，未提交')
        continue
      }
      const draft = resolved(this.store.job(job).draft, p)
      this.store.mark(job, p, 'preparing')
      this.start(p, async () => {
        let submitted = false
        try {
          const updated = await this.driver.publish(
            p,
            a.session!,
            draft,
            draft.media.map((m) => this.store.file(m)),
            () => {
              this.store.mark(job, p, 'submitting')
              submitted = true
            },
            (message) => {
              if (submitted) this.store.mark(job, p, 'submitting', message)
            },
          )
          if (!submitted) throw new StepError('适配器没有发起提交')
          this.store.mark(job, p, 'accepted', '已收到成功回执，公开展示以平台审核为准')
          if (updated) this.store.refresh(p, updated)
        } catch (e) {
          const message =
            e instanceof StepError || e instanceof Expired
              ? e.message
              : submitted
                ? '提交后连接中断，请核实平台记录'
                : '无法填写发布页，请检查网络、编辑器或账号权限'
          if (e instanceof Expired) this.store.setAccount(p, 'expired', message)
          this.store.mark(
            job,
            p,
            submitted ? 'unknown' : e instanceof Expired ? 'expired' : 'failed',
            message,
          )
        }
      })
    }
  }
  async stop() {
    this.stopping = true
    await this.driver.close()
    await Promise.allSettled(this.tasks)
  }
}
