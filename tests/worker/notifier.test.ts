import { afterEach, describe, expect, it, vi } from 'vitest'
import type { NotificationChannel } from '@shared/types'
import {
  buildNotificationVars,
  interpolateTemplate,
  sendChannelNotification,
} from '../../worker/services/notifier'

describe('worker/services/notifier', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('performs single-pass template replacement without double-interpolating variable values', () => {
    const vars = buildNotificationVars({
      monitor: { id: 'api-1', name: 'Edge $STATUS Monitor', target: 'https://example.com' },
      isUp: false,
      reason: 'Body contained literal $PING and $LOCATION',
      ping: 120,
      location: 'SJC',
      timeSec: 1700000000,
      timezone: 'UTC',
    })

    const rendered = interpolateTemplate('$TITLE :: $REASON :: $MONITOR_ID', vars)
    expect(rendered).toContain('Edge $STATUS Monitor')
    expect(rendered).toContain('Body contained literal $PING and $LOCATION')
    expect(rendered).toContain('api-1')
  })

  it('encodes interpolated webhook URL parameters safely without mutating URL structure', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('ok', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    const channel: NotificationChannel = {
      id: 'ch-webhook',
      name: 'Custom Hook',
      type: 'webhook',
      active: true,
      isDefault: false,
      createdAt: 1000,
      config: {
        url: 'https://hooks.example.com/alert?status=$STATUS&reason=$REASON',
        method: 'POST',
        payloadType: 'json',
        headers: { 'X-Monitor': '$MONITOR_NAME' },
        payload: { message: '$MSG' },
      },
    }

    const vars = buildNotificationVars({
      monitor: { id: 'm1', name: 'Web App', target: 'https://app.example.com' },
      isUp: false,
      reason: 'bad & broken=true',
      ping: 0,
      location: 'NRT',
      timeSec: 1700000000,
      timezone: 'UTC',
    })

    const res = await sendChannelNotification(channel, vars, {})
    expect(res.ok).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const calledUrl = String(fetchMock.mock.calls[0][0])
    expect(calledUrl).toBe(
      'https://hooks.example.com/alert?status=DOWN&reason=bad%20%26%20broken%3Dtrue'
    )
  })

  it('treats HTTP 200 JSON platform errors as failed deliveries while keeping plain ok responses successful', async () => {
    const vars = buildNotificationVars({
      monitor: { id: 'm1', name: 'Web App', target: 'https://app.example.com' },
      isUp: false,
      reason: 'Timeout',
      ping: 0,
      location: 'SJC',
      timeSec: 1700000000,
      timezone: 'UTC',
    })

    // DingTalk keyword error over HTTP 200
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ errcode: 310000, errmsg: 'keywords not in content' }), {
          status: 200,
        })
      )
    )
    const dingErr = await sendChannelNotification(
      {
        id: 'ch-ding',
        name: 'DingTalk',
        type: 'dingtalk',
        active: true,
        isDefault: false,
        createdAt: 1000,
        config: { webhookUrl: 'https://oapi.dingtalk.com/robot/send?access_token=abc' },
      },
      vars,
      {}
    )
    expect(dingErr.ok).toBe(false)
    expect(dingErr.error).toContain('keywords not in content')

    // DingTalk success over HTTP 200
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ errcode: 0, errmsg: 'ok' }), { status: 200 })
        )
    )
    const dingOk = await sendChannelNotification(
      {
        id: 'ch-ding',
        name: 'DingTalk',
        type: 'dingtalk',
        active: true,
        isDefault: false,
        createdAt: 1000,
        config: { webhookUrl: 'https://oapi.dingtalk.com/robot/send?access_token=abc' },
      },
      vars,
      {}
    )
    expect(dingOk.ok).toBe(true)

    // Feishu error (code or StatusCode !== 0)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ StatusCode: 19024, StatusMessage: 'Key Words Not Found' }), {
          status: 200,
        })
      )
    )
    const feishuErr = await sendChannelNotification(
      {
        id: 'ch-feishu',
        name: 'Feishu',
        type: 'feishu',
        active: true,
        isDefault: false,
        createdAt: 1000,
        config: { webhookUrl: 'https://open.feishu.cn/open-apis/bot/v2/hook/abc' },
      },
      vars,
      {}
    )
    expect(feishuErr.ok).toBe(false)
    expect(feishuErr.error).toContain('Key Words Not Found')

    // WeCom error
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ errcode: 93000, errmsg: 'invalid webhook url' }), {
          status: 200,
        })
      )
    )
    const wecomErr = await sendChannelNotification(
      {
        id: 'ch-wecom',
        name: 'WeCom',
        type: 'wecom',
        active: true,
        isDefault: false,
        createdAt: 1000,
        config: { webhookUrl: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc' },
      },
      vars,
      {}
    )
    expect(wecomErr.ok).toBe(false)
    expect(wecomErr.error).toContain('invalid webhook url')

    // Telegram ok: false over HTTP 200
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ ok: false, description: 'Bad Request: chat not found' }), {
          status: 200,
        })
      )
    )
    const tgErr = await sendChannelNotification(
      {
        id: 'ch-tg',
        name: 'Telegram',
        type: 'telegram',
        active: true,
        isDefault: false,
        createdAt: 1000,
        config: { botToken: '123:abc', chatId: '-1001' },
      },
      vars,
      {}
    )
    expect(tgErr.ok).toBe(false)
    expect(tgErr.error).toContain('chat not found')

    // Bark code !== 200 over HTTP 200
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ code: 400, message: 'failed to get device token' }), {
          status: 200,
        })
      )
    )
    const barkErr = await sendChannelNotification(
      {
        id: 'ch-bark',
        name: 'Bark',
        type: 'bark',
        active: true,
        isDefault: false,
        createdAt: 1000,
        config: { deviceKey: 'dev123' },
      },
      vars,
      {}
    )
    expect(barkErr.ok).toBe(false)
    expect(barkErr.error).toContain('failed to get device token')

    // Plain 'ok' text response remains ok: true
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('ok', { status: 200 })))
    const plainOk = await sendChannelNotification(
      {
        id: 'ch-tg-plain',
        name: 'Telegram',
        type: 'telegram',
        active: true,
        isDefault: false,
        createdAt: 1000,
        config: { botToken: '123:abc', chatId: '-1001' },
      },
      vars,
      {}
    )
    expect(plainOk.ok).toBe(true)
  })
})
