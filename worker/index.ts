import { DurableObject } from 'cloudflare:workers'
import type { MonitorRecord } from '@shared/types'
import { handleApiRequest } from './api'
import { getWorkerLocation, runLocalCheck } from './checker'
import type { Env } from './env'
import { runDueChecks } from './scheduler'

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/api/')) {
      return handleApiRequest(request, env)
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request)
    }
    return new Response('Assets binding not available', { status: 404 })
  },

  async scheduled(_controller: ScheduledController, env: Env, _ctx: ExecutionContext): Promise<void> {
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
