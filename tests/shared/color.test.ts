import { describe, expect, it } from 'vitest'
import { getStatusBarColor, getUptimeColor } from '@shared/color'
import { STATUS } from '@shared/types'

describe('shared/color', () => {
  it('maps uptime percentages to expected colors', () => {
    expect(getUptimeColor(null)).toBe('#94a3b8')
    expect(getUptimeColor(undefined)).toBe('#94a3b8')
    expect(getUptimeColor(Number.NaN)).toBe('#94a3b8')

    expect(getUptimeColor(100)).toBe('#10b981')
    expect(getUptimeColor(99.9, true)).toBe('#059669')
    expect(getUptimeColor(99.5)).toBe('#4ade80')
    expect(getUptimeColor(99, true)).toBe('#16a34a')
    expect(getUptimeColor(95)).toBe('#f59e0b')
    expect(getUptimeColor(94.99)).toBe('#ef4444')
  })

  it('maps status codes to bar colors', () => {
    expect(getStatusBarColor(STATUS.UP)).toBe('#10b981')
    expect(getStatusBarColor(STATUS.PENDING)).toBe('#f59e0b')
    expect(getStatusBarColor(STATUS.MAINTENANCE)).toBe('#3b82f6')
    expect(getStatusBarColor(STATUS.DOWN)).toBe('#ef4444')
  })
})
