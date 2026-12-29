import { remember } from './workspace/health.ts'
import { ArticleClient } from './article-api/client.ts'
import type { directRoutes } from './direct/routes.ts'
import type { Driver } from './browser.ts'
import { mediaIds, modeFor, site, type Platform } from './shared.ts'
import { BufferClient, Refused } from './buffer.ts'
import { Expired, StepError } from './platforms/tools.ts'
import { Store, Problem } from './store.ts'

export class Queue {
  busy = new Set<Platform>()
  tasks = new Set<Promise<void>>()
  stopping = false
  webYouTube?: ReturnType<typeof directRoutes>['webYouTube']
  constructor(
    public store: Store,
    public driver: Driver,
    public buffer = new BufferClient(),
    public articles = new ArticleClient(),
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
  private ensureCanConnect(p: Platform) {
    if (this.busy.has(p) || this.store.pending().some((t) => t.platform === p))
      throw new Problem('该平台正在使用中', 409)
    if (this.store.account(p).state === 'connected')
      throw new Problem('该平台已登录，切换账号请先断开', 409)
  }
  async connect(p: Platform, input: Parameters<BufferClient['connect']>[1]) {
    this.ensureCanConnect(p)
    this.busy.add(p)
    try {
      const { label, session } = await this.buffer.connect(p, input)
      this.store.setAccount(p, 'connected', label, session)
    } finally {
      this.busy.delete(p)
      this.pump()
    }
  }
  async connectArticle(p: Platform, input: unknown) {
    this.ensureCanConnect(p)
    if (site(p).provider !== 'articleApi') throw new Problem('请选择技术文章平台')
    this.busy.add(p)
    try {
      const { session, label } = await this.articles.connect(p, input)
      this.store.setAccount(p, 'connected', label, session)
      remember(this.store, p, p, label)
    } finally {
      this.busy.delete(p)
      this.pump()
    }
  }
  login(p: Platform) {
    this.ensureCanConnect(p)
    if (site(p).provider === 'buffer') throw new Problem('请选择 Buffer 渠道')
    this.store.setAccount(p, 'opening', '请在浏览器中扫码或使用平台提供的手机号登录')
    this.start(p, async () => {
      try {
        let observed: string | undefined
        const session = await this.driver.login(p, (v) => {
          observed = v
        })
        this.store.setAccount(p, 'connected', '', session)
        remember(this.store, p, p, observed)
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
      if (site(p).provider === 'articleApi') {
        const who = await this.articles.verify(p, a.session)
        remember(this.store, p, p, who.label)
        this.store.refresh(p, a.session)
      } else if (site(p).provider === 'buffer') {
        await this.buffer.verify(p, a.session)
        this.store.refresh(p, a.session)
      } else
        this.store.refresh(
          p,
          await this.driver.verify(p, a.session, (v) => remember(this.store, p, p, v)),
        )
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
  async sync(job: string, p: Platform) {
    const d = this.store.job(job).deliveries.find((x) => x.platform === p)
    if (
      site(p).provider !== 'buffer' ||
      !d ||
      !['forwarded', 'accepted', 'rejected'].includes(d.state) ||
      !d.remoteId
    )
      throw new Problem('没有待查询的 Buffer 回执', 409)
    const account = this.store.ledger.bound(job, p)
    if (this.busy.has(p)) throw new Problem('该平台正在使用中', 409)
    this.busy.add(p)
    try {
      this.store.bufferResult(job, p, await this.buffer.sync(account.session, d.remoteId))
      return this.store.job(job)
    } finally {
      this.busy.delete(p)
      this.pump()
    }
  }
  pump() {
    if (this.stopping) return
    for (const { job, platform: p, generation } of this.store.pending()) {
      if (this.busy.size >= 3) break
      if (this.busy.has(p)) continue
      const meta = this.store.ledger.forJob(job, p)
      const a = this.store.ledger.account(p, meta.profile)
      if (!a.session || a.state !== 'connected' || generation !== a.generation) {
        this.store.mark(job, p, 'expired', '账号已过期或变更，未提交')
        continue
      }
      const plan = this.store.db.prepare('SELECT due,executor FROM schedules WHERE job=?').get(job)
      if (
        plan &&
        meta.attempt === 1 &&
        (plan.executor === 'buffer'
          ? Number(plan.due) <= Date.now()
          : Date.now() - Number(plan.due) > 300000)
      ) {
        this.store.mark(job, p, 'failed', '排队期间已错过执行时刻，未提交，请重新安排')
        continue
      }
      const draft = meta.payload
      if (modeFor(p, draft.kind) !== meta.mode) {
        this.store.mark(job, p, 'failed', '平台操作变更，请重新核对')
        continue
      }
      this.store.mark(job, p, 'preparing')
      this.start(p, async () => {
        let submitted = false
        let verificationRequested = false
        try {
          const commit = () => {
            this.store.mark(job, p, 'submitting')
            submitted = true
          }
          if (p === 'youtube' && meta.profile.startsWith('youtube:browser')) {
            if (!this.webYouTube || !draft.youtubeWeb || draft.youtubeWeb !== generation)
              throw new Problem('请重新核对 YouTube 网页频道')
            const result = await this.webYouTube.post(draft, meta.id + '-' + meta.attempt, () => {
              submitted = true
              this.store.mark(
                job,
                p,
                'submitting',
                '请在「待你确认」中核对 YouTube 稿件和可见范围。发布后请等待原频道回查。',
              )
            })
            if (result.state === 'accepted' && result.ids.length === 1 && result.url)
              this.store.ledger.proof(meta.id, { workId: result.ids[0], url: result.url }, 'platform')
            this.store.mark(
              job,
              p,
              result.state === 'failed'
                ? 'failed'
                : result.state === 'accepted'
                  ? 'accepted'
                  : 'unknown',
              result.message,
            )
            return
          }
          const files = mediaIds(draft).map((m) => this.store.file(m))
          if (site(p).provider === 'articleApi') {
            if (files.length) throw new StepError('技术文章只接受公开 HTTPS 插图')
            const link = await this.articles.publish(p, a.session!, draft, commit)
            this.store.ledger.proof(meta.id, link, 'platform')
            this.store.mark(job, p, 'submitting', '已接收并返回作品链接，正在核对公开正文')
            // No failure of the independent read may send a successful write again.
            const visible = await this.articles
              .inspect(p, a.session!, draft, link.workId, link.url!)
              .catch(() => false)
            if (visible)
              this.store.db
                .prepare(
                  "UPDATE delivery_meta SET visibility='public' WHERE id=? AND workId=? AND url=?",
                )
                .run(meta.id, link.workId, link.url!)
            this.store.mark(
              job,
              p,
              'accepted',
              visible ? '已在未登录状态核对作品编号和正文' : '平台已接收，公开正文尚未核实',
            )
            return
          }
          if (site(p).provider === 'buffer') {
            const result = await this.buffer.publish(
              p,
              a.session!,
              draft,
              files,
              commit,
              meta.scheduled ?? undefined,
            )
            this.store.bufferResult(job, p, result)
            return
          }
          const updated = await this.driver.publish(
            p,
            a.session!,
            draft,
            files,
            commit,
            (message, state) => {
              if (!submitted) return
              if (state === 'verifying') verificationRequested = true
              this.store.mark(job, p, state, message)
            },
            (link) => this.store.ledger.proof(meta.id, link, 'platform'),
          )
          if (!submitted) throw new StepError('适配器没有发起提交')
          if (modeFor(p, draft.kind) === 'draft')
            this.store.mark(job, p, 'drafted', '已保存到平台草稿箱，请在平台确认后发表')
          else this.store.mark(job, p, 'accepted', '已收到成功回执，公开展示以平台审核为准')
          if (updated) this.store.ledger.updateAccount(p, meta.profile, updated)
        } catch (e) {
          const message =
            e instanceof StepError || e instanceof Expired || e instanceof Problem
              ? e.message
              : verificationRequested
                ? '平台要求本人扫码后连接中断，未收到投稿回执。请核对原账号的作品管理，避免重复发布'
                : submitted
                  ? '提交后连接中断，请核实平台记录'
                  : '无法填写发布页，请检查网络、编辑器或账号权限'
          if (e instanceof Expired) this.store.ledger.updateAccount(p, meta.profile, null, true)
          this.store.mark(
            job,
            p,
            e instanceof Refused
              ? 'failed'
              : submitted
                ? 'unknown'
                : e instanceof Expired
                  ? 'expired'
                  : 'failed',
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
