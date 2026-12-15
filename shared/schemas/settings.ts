import { z } from 'zod'
import type { WebDavBackupConfig } from '../types'

export const DEFAULT_WEBDAV_CONFIG: WebDavBackupConfig = {
  enabled: false,
  url: '',
  username: '',
  password: '',
  filenamePrefix: 'uptimedge-backup',
  autoBackupIntervalHours: 0,
  maxBackups: 10,
  lastBackupAt: 0,
  lastBackupAttemptAt: 0,
  lastBackupStatus: '',
  lastBackupMessage: '',
}

export function sanitizeFilenamePrefix(prefix: string | undefined): string {
  const cleaned = (prefix || 'uptimedge-backup')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .replace(/^-+|-+$/g, '')
  return cleaned || 'uptimedge-backup'
}

export function normalizeWebDavConfig(
  raw: unknown,
  fallback: WebDavBackupConfig = DEFAULT_WEBDAV_CONFIG
): WebDavBackupConfig {
  const obj =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const intervalRaw =
    obj.autoBackupIntervalHours !== undefined
      ? Number(obj.autoBackupIntervalHours)
      : fallback.autoBackupIntervalHours
  const autoBackupIntervalHours = Number.isFinite(intervalRaw)
    ? Math.max(0, Math.min(720, Math.round(intervalRaw)))
    : 0
  const maxRaw = obj.maxBackups !== undefined ? Number(obj.maxBackups) : fallback.maxBackups
  const maxBackups = Number.isFinite(maxRaw) ? Math.max(0, Math.min(100, Math.round(maxRaw))) : 10
  const lastAtRaw =
    obj.lastBackupAt !== undefined ? Number(obj.lastBackupAt) : fallback.lastBackupAt
  const lastBackupAt = Number.isFinite(lastAtRaw) && lastAtRaw >= 0 ? Math.round(lastAtRaw) : 0
  const lastAttemptRaw =
    obj.lastBackupAttemptAt !== undefined
      ? Number(obj.lastBackupAttemptAt)
      : fallback.lastBackupAttemptAt
  const lastBackupAttemptAt =
    Number.isFinite(lastAttemptRaw) && lastAttemptRaw >= 0 ? Math.round(lastAttemptRaw) : 0
  const statusRaw = obj.lastBackupStatus
  const lastBackupStatus: WebDavBackupConfig['lastBackupStatus'] =
    statusRaw === 'ok' || statusRaw === 'error' || statusRaw === ''
      ? statusRaw
      : fallback.lastBackupStatus

  return {
    enabled: autoBackupIntervalHours > 0,
    url: typeof obj.url === 'string' ? obj.url.trim() : fallback.url,
    username: typeof obj.username === 'string' ? obj.username.trim() : fallback.username,
    password: typeof obj.password === 'string' ? obj.password : fallback.password,
    filenamePrefix:
      typeof obj.filenamePrefix === 'string' && obj.filenamePrefix.trim()
        ? sanitizeFilenamePrefix(obj.filenamePrefix)
        : fallback.filenamePrefix,
    autoBackupIntervalHours,
    maxBackups,
    lastBackupAt,
    lastBackupAttemptAt,
    lastBackupStatus,
    lastBackupMessage:
      typeof obj.lastBackupMessage === 'string'
        ? obj.lastBackupMessage
        : fallback.lastBackupMessage,
  }
}

export const webDavConfigPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    url: z.string().optional(),
    username: z.string().optional(),
    password: z.string().optional(),
    filenamePrefix: z.string().optional(),
    autoBackupIntervalHours: z.coerce.number().finite().min(0).max(720).optional(),
    maxBackups: z.coerce.number().finite().min(0).max(100).optional(),
    lastBackupAt: z.coerce.number().finite().nonnegative().optional(),
    lastBackupAttemptAt: z.coerce.number().finite().nonnegative().optional(),
    lastBackupStatus: z.enum(['', 'ok', 'error']).optional(),
    lastBackupMessage: z.string().optional(),
  })
  .passthrough()

export const updateSettingsSchema = z.object({
  timezone: z.string().trim().min(1).optional(),
  heartbeatRetentionDays: z.coerce.number().finite().min(1).max(90).optional(),
  defaultStatusPageSlug: z.string().trim().min(1).optional(),
  defaultNotificationChannelIds: z.array(z.string()).optional(),
  groupOrder: z.array(z.string()).optional(),
  pinnedGroups: z.array(z.string()).optional(),
  webdav: webDavConfigPatchSchema.optional(),
})

export const updateGroupOrderSchema = z.object({
  groupOrder: z.array(z.string(), { error: 'groupOrder and pinnedGroups must be string arrays' }),
  pinnedGroups: z.array(z.string(), { error: 'groupOrder and pinnedGroups must be string arrays' }),
})

export const webDavRequestSchema = z.object({
  webdav: webDavConfigPatchSchema.optional(),
  save: z.boolean().optional(),
})

export const webDavFileActionSchema = z.object({
  webdav: webDavConfigPatchSchema.optional(),
  filename: z.string().trim().min(1, 'Backup filename is required'),
})
