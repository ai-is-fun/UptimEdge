import { z } from 'zod'
import { MAX_INTERVAL_SEC, MIN_INTERVAL_SEC } from '../interval'

export const monitorTypeSchema = z.enum(['http', 'tcp', 'dns', 'push'])

export const httpMethodSchema = z.enum(['GET', 'POST', 'PUT', 'PATCH', 'HEAD', 'OPTIONS'])

export const dnsRecordTypeSchema = z.enum(['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS'])

export const intervalSecSchema = z.preprocess(
  (val) => {
    if (typeof val === 'string') {
      const trimmed = val.trim()
      if (trimmed !== '') {
        const parsed = Number(trimmed)
        if (Number.isFinite(parsed)) return parsed
      }
    }
    return val
  },
  z
    .number({ error: 'intervalSec must be a finite integer number of seconds' })
    .int('intervalSec must be an integer number of seconds')
    .min(
      MIN_INTERVAL_SEC,
      `intervalSec must be between ${MIN_INTERVAL_SEC} and ${MAX_INTERVAL_SEC} seconds`
    )
    .max(
      MAX_INTERVAL_SEC,
      `intervalSec must be between ${MIN_INTERVAL_SEC} and ${MAX_INTERVAL_SEC} seconds`
    )
)

export const retryIntervalSecSchema = z.preprocess(
  (val) => {
    if (val === '' || val === undefined) return undefined
    if (val === null) return null
    if (typeof val === 'string') {
      const trimmed = val.trim()
      if (trimmed !== '') {
        const parsed = Number(trimmed)
        if (Number.isFinite(parsed)) return parsed
      }
    }
    return val
  },
  z
    .number({ error: 'retryIntervalSec must be an integer between 60 and 3600 seconds' })
    .int('retryIntervalSec must be an integer number of seconds')
    .min(MIN_INTERVAL_SEC, `retryIntervalSec must be at least ${MIN_INTERVAL_SEC} seconds`)
    .max(3600, 'retryIntervalSec cannot exceed 3600 seconds')
    .nullable()
    .optional()
)

export const monitorConfigExtraSchema = z
  .object({
    method: httpMethodSchema.optional(),
    expectedCodes: z.array(z.number().int().min(100).max(599)).optional(),
    headers: z.record(z.string(), z.string()).optional(),
    body: z.string().optional(),
    keyword: z.string().optional(),
    forbiddenKeyword: z.string().optional(),
    jsonPath: z.string().optional(),
    jsonExpected: z.string().optional(),
    followRedirects: z.boolean().optional(),
    dnsRecordType: dnsRecordTypeSchema.optional(),
    dnsExpected: z.string().optional(),
    dohUrl: z.string().optional(),
    checkProxy: z.string().optional(),
    checkProxyFallback: z.boolean().optional(),
    description: z.string().optional(),
    url: z.string().optional(),
    hideLatencyChart: z.boolean().optional(),
  })
  .passthrough()

export const upsertMonitorSchema = z.object({
  id: z.string().trim().optional(),
  name: z.string().trim().min(1, 'Monitor name is required'),
  type: monitorTypeSchema,
  active: z.boolean().optional(),
  groupName: z.string().optional(),
  sortOrder: z.number().finite().optional(),
  pinned: z.boolean().optional(),
  intervalSec: intervalSecSchema.optional(),
  retryIntervalSec: retryIntervalSecSchema,
  timeoutMs: z.coerce.number().finite().min(1000).max(60000).optional(),
  maxRetries: z.coerce.number().int().min(0).max(10).optional(),
  target: z.string().optional(),
  pushToken: z.string().nullable().optional(),
  config: monitorConfigExtraSchema.optional(),
  notificationChannelIds: z.array(z.string()).optional(),
  notificationDisabled: z.boolean().optional(),
})

export const testMonitorSchema = z
  .object({
    id: z.string().trim().optional(),
    name: z.string().optional(),
    type: monitorTypeSchema,
    intervalSec: z.unknown().optional(),
    timeoutMs: z.coerce.number().finite().min(1000).max(60000).optional(),
    target: z.string().optional(),
    config: monitorConfigExtraSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (data.type !== 'push' && !data.target?.trim()) {
      ctx.addIssue({
        code: 'custom',
        path: ['target'],
        message: 'Target is required',
      })
    }
  })

export const reorderMonitorsSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().trim().min(1, 'Each reorder item must include a valid monitor id'),
        sortOrder: z.coerce.number().finite('Each reorder item must include a numeric sortOrder'),
        pinned: z.boolean().optional(),
      })
    )
    .min(1, 'items array is required'),
})

export const toggleActiveSchema = z.object({
  active: z.boolean().optional(),
})

export const togglePinnedSchema = z.object({
  pinned: z.boolean().optional(),
})
