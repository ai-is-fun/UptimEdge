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
})
