import { describe, expect, it } from 'vitest'
import {
  DEFAULT_INTERVAL_SEC,
  MAX_INTERVAL_SEC,
  MIN_INTERVAL_SEC,
  MONITOR_INTERVAL_PRESETS,
  clampIntervalSec,
  isPresetInterval,
  parseIntervalInput,
  validateIntervalSec,
} from '@shared/interval'

describe('shared/interval', () => {
  it('recognizes preset intervals', () => {
    for (const preset of MONITOR_INTERVAL_PRESETS) {
      expect(isPresetInterval(preset)).toBe(true)
    }
    expect(isPresetInterval(90)).toBe(false)
  })

  it('validates integer second intervals within bounds', () => {
    expect(validateIntervalSec(MIN_INTERVAL_SEC)).toEqual({ ok: true, value: 60 })
    expect(validateIntervalSec('300')).toEqual({ ok: true, value: 300 })
    expect(validateIntervalSec(MAX_INTERVAL_SEC)).toEqual({ ok: true, value: 604800 })

    expect(validateIntervalSec('')).toMatchObject({ ok: false })
    expect(validateIntervalSec(12.5)).toMatchObject({ ok: false })
    expect(validateIntervalSec(59)).toMatchObject({ ok: false })
    expect(validateIntervalSec(MAX_INTERVAL_SEC + 1)).toMatchObject({ ok: false })
    expect(validateIntervalSec(Number.NaN)).toMatchObject({ ok: false })
  })

  it('clamps invalid or out-of-range intervals safely', () => {
    expect(clampIntervalSec(undefined)).toBe(DEFAULT_INTERVAL_SEC)
    expect(clampIntervalSec('abc')).toBe(DEFAULT_INTERVAL_SEC)
    expect(clampIntervalSec(10)).toBe(MIN_INTERVAL_SEC)
    expect(clampIntervalSec(9999999)).toBe(MAX_INTERVAL_SEC)
    expect(clampIntervalSec(120.4)).toBe(120)
  })

  it('parses human-friendly English and Chinese interval strings', () => {
    expect(parseIntervalInput('5')).toEqual({ ok: true, value: 300 })
    expect(parseIntervalInput('1.5')).toEqual({ ok: true, value: 90 })
    expect(parseIntervalInput('60s')).toEqual({ ok: true, value: 60 })
    expect(parseIntervalInput('2m')).toEqual({ ok: true, value: 120 })
    expect(parseIntervalInput('1h 30m')).toEqual({ ok: true, value: 5400 })
    expect(parseIntervalInput('1 day 2 hrs')).toEqual({ ok: true, value: 93600 })
    expect(parseIntervalInput('2小时 15分钟')).toEqual({ ok: true, value: 8100 })
    expect(parseIntervalInput('1天')).toEqual({ ok: true, value: 86400 })
    expect(parseIntervalInput('90秒')).toEqual({ ok: true, value: 90 })
  })

  it('rejects empty, malformed, and out-of-range interval strings', () => {
    expect(parseIntervalInput('   ')).toMatchObject({ ok: false, code: 'empty' })
    expect(parseIntervalInput('abc')).toMatchObject({ ok: false, code: 'format' })
    expect(parseIntervalInput('5x')).toMatchObject({ ok: false, code: 'format' })
    expect(parseIntervalInput('30s')).toMatchObject({ ok: false, code: 'min' })
    expect(parseIntervalInput('0.5')).toMatchObject({ ok: false, code: 'min' })
    expect(parseIntervalInput('8d')).toMatchObject({ ok: false, code: 'max' })
  })
})
