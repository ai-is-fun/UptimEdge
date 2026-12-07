import { describe, expect, it } from 'vitest'
import enLocale from '@/i18n/locales/en.json'
import zhLocale from '@/i18n/locales/zh-CN.json'
import { normalizeLocale } from '@/i18n'
import { formatDateTime, formatDuration, formatShortTime } from '@/utils/time'

function collectLeafEntries(node: unknown, prefix = ''): Array<{ key: string; value: unknown }> {
  if (!node || typeof node !== 'object' || Array.isArray(node)) {
    return prefix ? [{ key: prefix, value: node }] : []
  }
  const out: Array<{ key: string; value: unknown }> = []
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    const next = prefix ? `${prefix}.${k}` : k
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      out.push(...collectLeafEntries(v, next))
    } else {
      out.push({ key: next, value: v })
    }
  }
  return out
}

describe('client utils & i18n', () => {
  it('formats durations across units and locales', () => {
    expect(formatDuration(0, 'en')).toBe('0s')
    expect(formatDuration(45, 'zh-CN')).toBe('45 秒')
    expect(formatDuration(90, 'en')).toBe('1m 30s')
    expect(formatDuration(3660, 'en')).toBe('1h 1m')
    expect(formatDuration(90000, 'zh-CN')).toBe('1 天 1 小时')
    expect(formatDuration(Number.NaN, 'en')).toBe('0s')
  })

  it('formats timestamps and handles invalid dates gracefully', () => {
    expect(formatDateTime(Number.NaN, 'en')).toBe('NaN')
    expect(formatDateTime('not-a-date', 'en')).toBe('not-a-date')
    expect(formatDateTime(1700000000, 'en-US')).toContain('2023')

    expect(formatShortTime(Number.NaN, 'en')).toBe('')
    expect(formatShortTime(1700000000000, 'en-US')).toMatch(/^\d{2}:\d{2}$/)
  })

  it('normalizes supported locale codes', () => {
    expect(normalizeLocale('zh-TW')).toBe('zh-CN')
    expect(normalizeLocale('zh')).toBe('zh-CN')
    expect(normalizeLocale('en-GB')).toBe('en')
    expect(normalizeLocale('EN')).toBe('en')
    expect(normalizeLocale('fr-FR', 'en')).toBe('en')
    expect(normalizeLocale(undefined, 'zh-CN')).toBe('zh-CN')
  })

  it('keeps complete leaf key parity between en.json and zh-CN.json', () => {
    const enLeaves = collectLeafEntries(enLocale)
    const zhLeaves = collectLeafEntries(zhLocale)

    const enMap = new Map(enLeaves.map((x) => [x.key, x.value]))
    const zhMap = new Map(zhLeaves.map((x) => [x.key, x.value]))

    expect(enLeaves.length).toBeGreaterThan(0)
    expect([...enMap.keys()].filter((k) => !zhMap.has(k))).toEqual([])
    expect([...zhMap.keys()].filter((k) => !enMap.has(k))).toEqual([])

    const allowEmpty = new Set(['footer.poweredBySuffix'])
    for (const { key, value } of enLeaves) {
      expect(typeof value, `en.${key}`).toBe('string')
      if (!allowEmpty.has(key)) {
        expect((value as string).trim().length, `en.${key} empty`).toBeGreaterThan(0)
      }
    }
    for (const { key, value } of zhLeaves) {
      expect(typeof value, `zh-CN.${key}`).toBe('string')
      expect((value as string).trim().length, `zh-CN.${key} empty`).toBeGreaterThan(0)
    }
  })
})
