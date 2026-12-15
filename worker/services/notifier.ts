import type { MonitorRecord, NotificationChannel } from '@shared/types'
import { resolveSecretValue, type Env } from '../env'
import { fetchTimeout } from './checker'

export type NotificationPayloadVars = {
  title: string
  msg: string
  monitorName: string
  monitorId: string
  status: 'UP' | 'DOWN'
  reason: string
  ping: number
  location: string
  time: string
}

export type ChannelSendResult = {
  channelId: string
  channelName: string
  ok: boolean
  status?: number
  error?: string
}

export function buildNotificationVars(params: {
  monitor: Pick<MonitorRecord, 'id' | 'name' | 'target'>
  isUp: boolean
  reason: string
  ping: number
  location: string
  timeSec: number
  timezone: string
}): NotificationPayloadVars {
  let formattedTime: string
  try {
    formattedTime = new Intl.DateTimeFormat('en-US', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZone: params.timezone || 'UTC',
    }).format(new Date(params.timeSec * 1000))
  } catch {
    formattedTime = new Date(params.timeSec * 1000).toISOString()
  }

  const status = params.isUp ? 'UP' : 'DOWN'
  const icon = params.isUp ? '✅' : '🔴'
  const title = `${icon} [${status}] ${params.monitor.name}`
  const msg = params.isUp
    ? `${icon} ${params.monitor.name} is back UP!\nPing: ${params.ping}ms (${params.location})\nMessage: ${params.reason}\nTime: ${formattedTime}`
    : `${icon} ${params.monitor.name} is DOWN!\nReason: ${params.reason}\nLocation: ${params.location}\nTime: ${formattedTime}`

  return {
    title,
    msg,
    monitorName: params.monitor.name,
    monitorId: params.monitor.id,
    status,
    reason: params.reason,
    ping: params.ping,
    location: params.location,
    time: formattedTime,
  }
}

const TEMPLATE_TOKEN_RE =
  /\$(MSG|TITLE|MONITOR_NAME|MONITOR_ID|STATUS|REASON|PING|LOCATION|TIME)\b/g

function lookupTemplateVar(key: string, vars: NotificationPayloadVars): string {
  switch (key) {
    case 'MSG':
      return vars.msg
    case 'TITLE':
      return vars.title
    case 'MONITOR_NAME':
      return vars.monitorName
    case 'MONITOR_ID':
      return vars.monitorId
    case 'STATUS':
      return vars.status
    case 'REASON':
      return vars.reason
    case 'PING':
      return String(vars.ping)
    case 'LOCATION':
      return vars.location
    case 'TIME':
      return vars.time
    default:
      return `$${key}`
  }
}

export function interpolateTemplate(
  str: string,
  vars: NotificationPayloadVars,
  encode = false
): string {
  return str.replace(TEMPLATE_TOKEN_RE, (_match, key: string) => {
    const val = lookupTemplateVar(key, vars)
    return encode ? encodeURIComponent(val) : val
  })
}

function interpolateValue(val: unknown, vars: NotificationPayloadVars): unknown {
  if (typeof val === 'string') return interpolateTemplate(val, vars)
  if (Array.isArray(val)) return val.map((v) => interpolateValue(v, vars))
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = interpolateValue(v, vars)
    }
    return out
  }
  return val
}

function extractPlatformError(type: NotificationChannel['type'], rawText: string): string | null {
  if (!rawText) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const obj = parsed as Record<string, unknown>

  switch (type) {
    case 'telegram':
      if (obj.ok === false) {
        return typeof obj.description === 'string' && obj.description
          ? obj.description
          : 'Telegram API error'
      }
      return null
    case 'dingtalk':
    case 'wecom':
      if (typeof obj.errcode === 'number' && obj.errcode !== 0) {
        return typeof obj.errmsg === 'string' && obj.errmsg ? obj.errmsg : `errcode ${obj.errcode}`
      }
      return null
    case 'feishu':
      if (
        (typeof obj.code === 'number' && obj.code !== 0) ||
        (typeof obj.StatusCode === 'number' && obj.StatusCode !== 0)
      ) {
        return (
          (typeof obj.msg === 'string' && obj.msg) ||
          (typeof obj.StatusMessage === 'string' && obj.StatusMessage) ||
          `code ${String(obj.code ?? obj.StatusCode)}`
        )
      }
      return null
    case 'bark':
      if (typeof obj.code === 'number' && obj.code !== 200) {
        return typeof obj.message === 'string' && obj.message ? obj.message : `code ${obj.code}`
      }
      return null
    default:
      return null
  }
}

export async function sendChannelNotification(
  rawChannel: NotificationChannel,
  vars: NotificationPayloadVars,
  env: Env
): Promise<ChannelSendResult> {
  const channel = resolveSecretValue(rawChannel, env)
  const cfg = channel.config
  const timeout = cfg.timeoutMs || 8000

  try {
    let url = ''
    let method: string = 'POST'
    const headers = new Headers({ 'Content-Type': 'application/json' })
    let body: string | undefined

    switch (channel.type) {
      case 'telegram': {
        if (!cfg.botToken || !cfg.chatId) {
          return {
            channelId: channel.id,
            channelName: channel.name,
            ok: false,
            error: 'Telegram botToken and chatId are required',
          }
        }
        url = `https://api.telegram.org/bot${cfg.botToken}/sendMessage`
        body = JSON.stringify({
          chat_id: cfg.chatId,
          text: vars.msg,
          disable_web_page_preview: true,
        })
        break
      }
      case 'discord': {
        if (!cfg.webhookUrl) {
          return {
            channelId: channel.id,
            channelName: channel.name,
            ok: false,
            error: 'Discord webhookUrl is required',
          }
        }
        url = cfg.webhookUrl
        body = JSON.stringify({
          username: 'UptimEdge',
          embeds: [
            {
              title: vars.title,
              description: vars.msg,
              color: vars.status === 'UP' ? 0x10b981 : 0xef4444,
              timestamp: new Date().toISOString(),
            },
          ],
        })
        break
      }
      case 'feishu': {
        if (!cfg.webhookUrl) {
          return {
            channelId: channel.id,
            channelName: channel.name,
            ok: false,
            error: 'Feishu webhookUrl is required',
          }
        }
        url = cfg.webhookUrl
        body = JSON.stringify({
          msg_type: 'text',
          content: { text: vars.msg },
        })
        break
      }
      case 'dingtalk': {
        if (!cfg.webhookUrl) {
          return {
            channelId: channel.id,
            channelName: channel.name,
            ok: false,
            error: 'DingTalk webhookUrl is required',
          }
        }
        url = cfg.webhookUrl
        body = JSON.stringify({
          msgtype: 'text',
          text: { content: vars.msg },
        })
        break
      }
      case 'wecom': {
        if (!cfg.webhookUrl) {
          return {
            channelId: channel.id,
            channelName: channel.name,
            ok: false,
            error: 'WeCom webhookUrl is required',
          }
        }
        url = cfg.webhookUrl
        body = JSON.stringify({
          msgtype: 'text',
          text: { content: vars.msg },
        })
        break
      }
      case 'slack': {
        if (!cfg.webhookUrl) {
          return {
            channelId: channel.id,
            channelName: channel.name,
            ok: false,
            error: 'Slack webhookUrl is required',
          }
        }
        url = cfg.webhookUrl
        body = JSON.stringify({ text: vars.msg })
        break
      }
      case 'bark': {
        if (!cfg.deviceKey) {
          return {
            channelId: channel.id,
            channelName: channel.name,
            ok: false,
            error: 'Bark deviceKey is required',
          }
        }
        const server = (cfg.serverUrl || 'https://api.day.app').replace(/\/+$/, '')
        url = `${server}/push`
        body = JSON.stringify({
          device_key: cfg.deviceKey,
          title: vars.title,
          body: vars.msg,
          group: 'UptimEdge',
        })
        break
      }
      case 'webhook':
      default: {
        if (!cfg.url) {
          return {
            channelId: channel.id,
            channelName: channel.name,
            ok: false,
            error: 'Webhook URL is required',
          }
        }
        url = interpolateTemplate(cfg.url, vars, true)
        const payloadType = cfg.payloadType || 'json'
        method = cfg.method || (payloadType === 'param' ? 'GET' : 'POST')
        if (cfg.headers) {
          for (const [k, v] of Object.entries(cfg.headers)) {
            headers.set(k, interpolateTemplate(String(v), vars))
          }
        }
        const rendered = interpolateValue(cfg.payload ?? { text: '$MSG' }, vars) as Record<
          string,
          unknown
        >

        if (payloadType === 'param') {
          const u = new URL(url)
          for (const [k, v] of Object.entries(rendered)) {
            u.searchParams.append(k, String(v))
          }
          url = u.toString()
          headers.delete('Content-Type')
          body = undefined
        } else if (payloadType === 'x-www-form-urlencoded') {
          headers.set('Content-Type', 'application/x-www-form-urlencoded')
          const params = new URLSearchParams()
          for (const [k, v] of Object.entries(rendered)) {
            params.append(k, String(v))
          }
          body = params.toString()
        } else {
          body = JSON.stringify(rendered)
        }
        break
      }
    }

    const resp = await fetchTimeout(url, timeout, {
      method,
      headers,
      body: ['GET', 'HEAD'].includes(method.toUpperCase()) ? undefined : body,
    })

    if (!resp.ok) {
      const text = await resp.text().catch(() => '')
      return {
        channelId: channel.id,
        channelName: channel.name,
        ok: false,
        status: resp.status,
        error: text.slice(0, 280) || `HTTP ${resp.status}`,
      }
    }

    if (
      channel.type === 'telegram' ||
      channel.type === 'dingtalk' ||
      channel.type === 'wecom' ||
      channel.type === 'feishu' ||
      channel.type === 'bark'
    ) {
      const text = await resp.text().catch(() => '')
      const platformError = extractPlatformError(channel.type, text)
      if (platformError) {
        return {
          channelId: channel.id,
          channelName: channel.name,
          ok: false,
          status: resp.status,
          error: platformError.slice(0, 280),
        }
      }
    } else {
      await resp.body?.cancel().catch(() => {})
    }

    return {
      channelId: channel.id,
      channelName: channel.name,
      ok: true,
      status: resp.status,
    }
  } catch (e: unknown) {
    return {
      channelId: channel.id,
      channelName: channel.name,
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    }
  }
}

export async function dispatchMonitorNotifications(
  channels: NotificationChannel[],
  vars: NotificationPayloadVars,
  env: Env
): Promise<ChannelSendResult[]> {
  if (channels.length === 0) return []
  return Promise.all(channels.map((ch) => sendChannelNotification(ch, vars, env)))
}
