import { DurableObject } from 'cloudflare:workers'
import type { MonitorRecord } from '@shared/types'
import { app } from './app'
import type { Env } from './env'
import { getWorkerLocation, runLocalCheck } from './services/checker'
import { runDueChecks } from './services/scheduler'

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/api/')) {
      return app.fetch(request, env, ctx)
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request)
    }
    return new Response('Assets binding not available', { status: 404 })
  },

  async scheduled(
    _controller: ScheduledController,
    env: Env,
    _ctx: ExecutionContext
  ): Promise<void> {
    const summary = await runDueChecks(env)
    console.log(
      `[UptimEdge Cron @ ${summary.location}] checked=${summary.checkedCount}, up=${summary.upCount}, down=${summary.downCount}, pending=${summary.pendingCount}, maint=${summary.maintenanceCount}`
    )
  },
} satisfies ExportedHandler<Env>

export class RemoteChecker extends DurableObject {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
  }

  async checkMonitor(
    monitor: MonitorRecord
  ): Promise<{ location: string; up: boolean; ping: number; msg: string }> {
    const location = await getWorkerLocation()
    const result = await runLocalCheck(monitor)
    return { location, ...result }
  }

  async kill() {
    this.ctx.blockConcurrencyWhile(async () => {
      throw 'killed'
    })
  }
}
