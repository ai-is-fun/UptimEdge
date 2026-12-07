import { describe, expect, it } from 'vitest'
import { UNGROUPED_KEY, compareMonitors, normalizeGroupKey, orderGroupKeys } from '@shared/sorting'

describe('shared/sorting', () => {
  it('normalizes group keys by trimming whitespace', () => {
    expect(normalizeGroupKey(null)).toBe('')
    expect(normalizeGroupKey(undefined)).toBe('')
    expect(normalizeGroupKey('  Core API  ')).toBe('Core API')
  })

  it('sorts monitors by pinned desc, sortOrder asc, then createdAt asc', () => {
    const items = [
      { id: 'd', pinned: false, sortOrder: 1, createdAt: 10 },
      { id: 'c', pinned: false, sortOrder: 0, createdAt: 20 },
      { id: 'b', pinned: false, sortOrder: 0, createdAt: 10 },
      { id: 'a', pinned: true, sortOrder: 5, createdAt: 99 },
    ]
    const sorted = [...items].sort(compareMonitors).map((x) => x.id)
    expect(sorted).toEqual(['a', 'b', 'c', 'd'])
  })

  it('orders groups by pinned, explicit order, discovery, and ungrouped last', () => {
    const result = orderGroupKeys(
      [UNGROUPED_KEY, 'Edge', 'Core', 'Core ', 'Billing', 'Infra'],
      ['Billing', 'Core'],
      ['Infra', 'Edge']
    )
    expect(result).toEqual(['Infra', 'Edge', 'Billing', 'Core', UNGROUPED_KEY])
  })

  it('respects explicit order when ungrouped is pinned or explicitly ordered', () => {
    const result = orderGroupKeys(['API', UNGROUPED_KEY, 'DB'], ['DB', UNGROUPED_KEY, 'API'], [])
    expect(result).toEqual(['DB', UNGROUPED_KEY, 'API'])
  })
})
