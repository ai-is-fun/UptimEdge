import type { CheckExecutionResult, MonitorConfigExtra, MonitorRecord } from '@shared/types'
import { resolveSecretValue, type Env } from '../env'

export async function getWorkerLocation(): Promise<string> {
  try {
    const res = await fetch('https://cloudflare.com/cdn-cgi/trace')
    const text = await res.text()
    return /^colo=(.*)$/m.exec(text)?.[1] || 'EDGE'
  } catch {
    return 'LOCAL'
  }
}

export function fetchTimeout(
  url: string,
  ms: number,
  { signal, ...options }: RequestInit<RequestInitCfProperties> = {}
): Promise<Response> {
  const controller = new AbortController()
  const onAbort = () => controller.abort()
  if (signal) {
    if (signal.aborted) {
      controller.abort()
    } else {
      signal.addEventListener('abort', onAbort, { once: true })
    }
  }
  const timeout = setTimeout(() => controller.abort(), ms)
  return fetch(url, { signal: controller.signal, ...options }).finally(() => {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', onAbort)
  })
}

export function withTimeout<T>(millis: number, promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<T>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out after ${millis}ms`)), millis)
  })
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer)
  })
}

function getByJsonPath(obj: unknown, path: string): unknown {
  const segments = path
    .replace(/^\$\.?/, '')
    .split('.')
    .filter(Boolean)
  let current: unknown = obj
  for (const seg of segments) {
    if (current === null || current === undefined || typeof current !== 'object') return undefined
    const bracketMatch = /^([^[]+)\[(\d+)\]$/.exec(seg)
    if (bracketMatch) {
      const container = (current as Record<string, unknown>)[bracketMatch[1]]
      current = Array.isArray(container) ? container[Number(bracketMatch[2])] : undefined
    } else {
      current = (current as Record<string, unknown>)[seg]
    }
  }
  return current
}

function evaluateHttpBodyAssertions(
  bodyText: string,
  cfg: MonitorConfigExtra,
  ping: number
): { up: boolean; ping: number; msg: string } | null {
  if (cfg.keyword && !bodyText.includes(cfg.keyword)) {
    return { up: false, ping, msg: `Keyword "${cfg.keyword}" not found` }
  }
  if (cfg.forbiddenKeyword && bodyText.includes(cfg.forbiddenKeyword)) {
    return { up: false, ping, msg: `Forbidden keyword "${cfg.forbiddenKeyword}" found` }
  }
  if (cfg.jsonPath) {
    let parsed: unknown
    try {
      parsed = JSON.parse(bodyText)
    } catch {
      return { up: false, ping, msg: 'Response is not valid JSON for JSON path check' }
    }
    const actual = getByJsonPath(parsed, cfg.jsonPath)
    if (actual === undefined) {
      return { up: false, ping, msg: `JSON path "${cfg.jsonPath}" not found` }
    }
    if (cfg.jsonExpected !== undefined && cfg.jsonExpected !== '') {
      if (String(actual) !== cfg.jsonExpected) {
        return {
          up: false,
          ping,
          msg: `JSON "${cfg.jsonPath}" = "${String(actual)}" (expected "${cfg.jsonExpected}")`,
        }
      }
    }
  }
  return null
}

async function checkHttpMonitor(
  monitor: MonitorRecord
): Promise<{ up: boolean; ping: number; msg: string }> {
  const startTime = Date.now()
  const cfg = monitor.config
  const timeoutMs = monitor.timeoutMs || 10000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const headers = new Headers()
    if (cfg.headers) {
      for (const [k, v] of Object.entries(cfg.headers)) {
        headers.set(k, String(v))
      }
    }
    if (!headers.has('user-agent')) {
      headers.set('user-agent', 'UptimEdge/1.0')
    }

    const method = (cfg.method || 'GET').toUpperCase()
    const response = await fetch(monitor.target, {
      method,
      headers,
      body: ['GET', 'HEAD'].includes(method) ? undefined : cfg.body,
      redirect: cfg.followRedirects === false ? 'manual' : 'follow',
      signal: controller.signal,
      cf: {
        cacheTtlByStatus: { '100-599': -1 },
      },
    })

    const ping = Date.now() - startTime
    const code = response.status

    if (cfg.expectedCodes && cfg.expectedCodes.length > 0) {
      if (!cfg.expectedCodes.includes(code)) {
        await response.body?.cancel().catch(() => {})
        return {
          up: false,
          ping,
          msg: `HTTP ${code} (expected ${cfg.expectedCodes.join(', ')})`,
        }
      }
    } else if (code < 200 || code > 299) {
      await response.body?.cancel().catch(() => {})
      return { up: false, ping, msg: `HTTP ${code} (expected 2xx)` }
    }

    const needsBody = Boolean(cfg.keyword || cfg.forbiddenKeyword || cfg.jsonPath)
    if (needsBody) {
      const bodyText = await response.text()
      const failed = evaluateHttpBodyAssertions(bodyText, cfg, ping)
      if (failed) return failed
    } else {
      await response.body?.cancel().catch(() => {})
    }

    return { up: true, ping, msg: `HTTP ${code} OK` }
  } catch (e: unknown) {
    const err = e instanceof Error ? e : new Error(String(e))
    if (err.name === 'AbortError') {
      return {
        up: false,
        ping: timeoutMs,
        msg: `Timeout after ${timeoutMs}ms`,
      }
    }
    return { up: false, ping: 0, msg: `${err.name}: ${err.message}` }
  } finally {
    clearTimeout(timer)
  }
}

async function checkTcpMonitor(
  monitor: MonitorRecord
): Promise<{ up: boolean; ping: number; msg: string }> {
  const startTime = Date.now()
  let socket: { opened: Promise<unknown>; close: () => Promise<void> } | null = null
  try {
    const { connect } = await import('cloudflare:sockets')
    const parsed = new URL('https://' + monitor.target.replace(/^https?:\/\//i, ''))
    const port = Number(parsed.port)
    if (!parsed.hostname || !port) {
      return { up: false, ping: 0, msg: 'Invalid TCP target (use host:port)' }
    }
    socket = connect({ hostname: parsed.hostname, port })
    await withTimeout(monitor.timeoutMs || 10000, socket.opened)
    const ping = Date.now() - startTime
    return { up: true, ping, msg: `TCP ${parsed.hostname}:${port} OK` }
  } catch (e: unknown) {
    const err = e instanceof Error ? e : new Error(String(e))
    const timedOut = err.message.toLowerCase().includes('timed out')
    return {
      up: false,
      ping: timedOut ? monitor.timeoutMs || 10000 : 0,
      msg: `${err.name}: ${err.message}`,
    }
  } finally {
    if (socket) {
      await socket.close().catch(() => {})
    }
  }
}

async function checkDnsMonitor(
  monitor: MonitorRecord
): Promise<{ up: boolean; ping: number; msg: string }> {
  const startTime = Date.now()
  const cfg = monitor.config
  const recordType = cfg.dnsRecordType || 'A'
  const dohBase = cfg.dohUrl?.trim() || 'https://cloudflare-dns.com/dns-query'
  try {
    const url = new URL(dohBase)
    url.searchParams.set('name', monitor.target)
    url.searchParams.set('type', recordType)

    const resp = await fetchTimeout(url.toString(), monitor.timeoutMs || 10000, {
      headers: { accept: 'application/dns-json' },
    })
    const ping = Date.now() - startTime
    if (!resp.ok) {
      return { up: false, ping, msg: `DoH HTTP ${resp.status}` }
    }

    const data = (await resp.json()) as {
      Status?: number
      Answer?: { data?: string; name?: string }[]
    }
    if (data.Status !== 0) {
      return { up: false, ping, msg: `DNS RCODE ${data.Status}` }
    }
    const answers = (data.Answer ?? []).map((a) => String(a.data ?? '').replace(/^"|"$/g, ''))
    if (answers.length === 0) {
      return { up: false, ping, msg: `No ${recordType} records found` }
    }

    if (cfg.dnsExpected && cfg.dnsExpected.trim()) {
      const expected = cfg.dnsExpected.trim()
      const matched = answers.some((ans) => ans === expected || ans.includes(expected))
      if (!matched) {
        return {
          up: false,
          ping,
          msg: `Expected "${expected}", got [${answers.slice(0, 3).join(', ')}]`,
        }
      }
    }

    return { up: true, ping, msg: `${recordType}: ${answers.slice(0, 2).join(', ')}` }
  } catch (e: unknown) {
    const err = e instanceof Error ? e : new Error(String(e))
    return { up: false, ping: 0, msg: `DNS error: ${err.message}` }
  }
}

export async function runLocalCheck(
  monitor: MonitorRecord
): Promise<{ up: boolean; ping: number; msg: string }> {
  switch (monitor.type) {
    case 'tcp':
      return checkTcpMonitor(monitor)
    case 'dns':
      return checkDnsMonitor(monitor)
    case 'http':
    default:
      return checkHttpMonitor(monitor)
  }
}

async function checkWithGlobalPing(
  monitor: MonitorRecord
): Promise<{ location: string; up: boolean; ping: number; msg: string }> {
  const proxyUrl = monitor.config.checkProxy!
  const gpUrl = new URL(proxyUrl)
  const token = gpUrl.hostname
  const magic = gpUrl.searchParams.get('magic')

  if (monitor.type === 'dns') {
    throw new Error(
      'Globalping proxy currently supports HTTP and TCP monitors; use worker://<region> or a custom proxy for DNS'
    )
  }

  let payload: Record<string, unknown>
  if (monitor.type === 'tcp') {
    const parsed = new URL('https://' + monitor.target.replace(/^https?:\/\//i, ''))
    payload = {
      type: 'ping',
      target: parsed.hostname,
      locations: magic ? [{ magic }] : undefined,
      measurementOptions: {
        port: Number(parsed.port),
        packets: 1,
        protocol: 'tcp',
      },
    }
  } else {
    const targetUrl = new URL(monitor.target)
    payload = {
      type: 'http',
      target: targetUrl.hostname,
      locations: magic ? [{ magic }] : undefined,
      measurementOptions: {
        request: {
          method: monitor.config.method || 'GET',
          path: targetUrl.pathname,
          query: targetUrl.search || undefined,
          headers: monitor.config.headers ?? {},
        },
        port: targetUrl.port ? Number(targetUrl.port) : targetUrl.protocol === 'http:' ? 80 : 443,
        protocol: targetUrl.protocol.replace(':', ''),
      },
    }
  }

  const createResp = await fetchTimeout('https://api.globalping.io/v1/measurements', 5000, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  })
  const created = (await createResp.json()) as { id?: string; error?: { message?: string } }
  if (createResp.status !== 202 || !created.id) {
    throw new Error(created.error?.message || `Globalping HTTP ${createResp.status}`)
  }

  const startPoll = Date.now()
  let result: {
    status?: string
    results?: Array<{
      probe: { country: string; city: string }
      result?: {
        status?: string
        rawOutput?: string
        rawBody?: string
        statusCode?: number
        stats?: { avg?: number }
        timings?: { total?: number }
      }
    }>
  }
  while (true) {
    if (Date.now() - startPoll > (monitor.timeoutMs || 10000) + 3000) {
      throw new Error('Globalping polling timeout')
    }
    const pollResp = await fetchTimeout(
      `https://api.globalping.io/v1/measurements/${created.id}`,
      5000
    )
    result = (await pollResp.json()) as typeof result
    if (result.status !== 'in-progress') break
    await new Promise((r) => setTimeout(r, 800))
  }

  const probe = result.results?.[0]
  if (result.status !== 'finished' || probe?.result?.status !== 'finished') {
    throw new Error(probe?.result?.rawOutput?.slice(0, 120) || 'Globalping failed')
  }

  const location = `${probe.probe.country}/${probe.probe.city}`
  if (monitor.type === 'tcp') {
    return {
      location,
      up: true,
      ping: Math.round(probe.result.stats?.avg ?? 0),
      msg: 'TCP OK',
    }
  }

  const code = probe.result.statusCode ?? 0
  const ping = Math.round(probe.result.timings?.total ?? 0)
  const expected = monitor.config.expectedCodes
  const okCode =
    expected && expected.length > 0 ? expected.includes(code) : code >= 200 && code <= 299
  if (!okCode) {
    return { location, up: false, ping, msg: `HTTP ${code}` }
  }

  const needsBody = Boolean(
    monitor.config.keyword || monitor.config.forbiddenKeyword || monitor.config.jsonPath
  )
  if (needsBody) {
    const failed = evaluateHttpBodyAssertions(
      String(probe.result.rawBody ?? ''),
      monitor.config,
      ping
    )
    if (failed) return { location, ...failed }
  }

  return { location, up: true, ping, msg: `HTTP ${code} OK` }
}

export async function executeMonitorCheck(
  rawMonitor: MonitorRecord,
  defaultLocation: string,
  env: Env
): Promise<CheckExecutionResult> {
  const monitor = resolveSecretValue(rawMonitor, env)
  const proxy = monitor.config.checkProxy?.trim()

  if (proxy) {
    try {
      if (proxy.startsWith('worker://')) {
        if (!env.REMOTE_CHECKER_DO) {
          throw new Error('REMOTE_CHECKER_DO binding is unavailable')
        }
        const hint = proxy.slice('worker://'.length)
        const id = env.REMOTE_CHECKER_DO.idFromName(`${monitor.id}:${hint}`)
        const stub = env.REMOTE_CHECKER_DO.get(id, {
          locationHint: hint as DurableObjectLocationHint,
        })
        const remote = await stub.checkMonitor(monitor)
        await stub.kill().catch(() => {})
        return {
          monitorId: monitor.id,
          up: remote.up,
          ping: remote.ping,
          msg: remote.msg,
          location: remote.location,
        }
      }

      if (proxy.startsWith('globalping://')) {
        const gp = await checkWithGlobalPing(monitor)
        return { monitorId: monitor.id, ...gp }
      }

      const proxyResp = await fetchTimeout(proxy, (monitor.timeoutMs || 10000) + 5000, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(monitor),
      })
      const data = (await proxyResp.json()) as {
        location?: string
        up?: boolean
        ping?: number
        msg?: string
        status?: { up: boolean; ping: number; err: string }
      }
      if (data.status) {
        return {
          monitorId: monitor.id,
          up: data.status.up,
          ping: data.status.ping,
          msg: data.status.err || 'OK',
          location: data.location || defaultLocation,
        }
      }
      return {
        monitorId: monitor.id,
        up: Boolean(data.up),
        ping: Number(data.ping ?? 0),
        msg: data.msg || (data.up ? 'OK' : 'Proxy check failed'),
        location: data.location || defaultLocation,
      }
    } catch (e: unknown) {
      if (monitor.config.checkProxyFallback) {
        const local = await runLocalCheck(monitor)
        return { monitorId: monitor.id, ...local, location: defaultLocation }
      }
      return {
        monitorId: monitor.id,
        up: false,
        ping: 0,
        msg: `Check proxy error: ${e instanceof Error ? e.message : String(e)}`,
        location: 'PROXY_ERR',
      }
    }
  }

  const local = await runLocalCheck(monitor)
  return {
    monitorId: monitor.id,
    up: local.up,
    ping: local.ping,
    msg: local.msg,
    location: defaultLocation,
  }
}
