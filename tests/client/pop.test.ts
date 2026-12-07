import { describe, expect, it } from 'vitest'
import { codeToCountry } from '@/utils/pop'

describe('codeToCountry (Cloudflare PoP & ISO region lookup)', () => {
  it('maps major Cloudflare IATA PoP codes case-insensitively', () => {
    expect(codeToCountry('NRT')).toContain('Japan')
    expect(codeToCountry('nrt')).toContain('Japan')
    expect(codeToCountry('SJC')).toContain('United States')
    expect(codeToCountry('LHR')).toContain('United Kingdom')
    expect(codeToCountry('HKG')).toContain('Hong Kong')
    expect(codeToCountry('SIN')).toContain('Singapore')
    expect(codeToCountry('FRA')).toContain('Germany')
    expect(codeToCountry('SYD')).toContain('Australia')
  })

  it('handles slash-delimited location compounds and ISO country code fallback', () => {
    expect(codeToCountry('NRT/edge')).toMatch(/^Japan\/.+\/edge$/)
    expect(codeToCountry('JP')).toBe('Japan')
    expect(codeToCountry('de')).toBe('Germany')
  })

  it('falls back gracefully for unknown or empty codes', () => {
    expect(codeToCountry('ZZZ')).toBe('ZZZ')
    expect(codeToCountry('')).toBe('')
    expect(codeToCountry('   ')).toBe('   ')
  })
})
