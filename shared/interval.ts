export const DEFAULT_INTERVAL_SEC = 3600 // 1 hour
export const MIN_INTERVAL_SEC = 60 // 1 minute (Cloudflare Cron floor)
export const MAX_INTERVAL_SEC = 604800 // 7 days

export const MONITOR_INTERVAL_PRESETS = [
  60, // 1min
  300, // 5min
  1800, // 30min
  3600, // 1hour (default)
  43200, // 12hour
  86400, // 1day
] as const

export type MonitorIntervalPreset = (typeof MONITOR_INTERVAL_PRESETS)[number]
export type IntervalUnit = 'minute' | 'hour' | 'day'

export type IntervalValidationResult =
  | { ok: true; value: number }
  | { ok: false; error: string }

const UNIT_MULTIPLIERS: Record<IntervalUnit, number> = {
  minute: 60,
  hour: 3600,
  day: 86400,
}

function parseFiniteNumber(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (trimmed === '') return null
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

export function isPresetInterval(sec: number): boolean {
  return (MONITOR_INTERVAL_PRESETS as readonly number[]).includes(sec)
}

export function validateIntervalSec(raw: unknown): IntervalValidationResult {
  const num = parseFiniteNumber(raw)
  if (num === null) {
    return {
      ok: false,
      error: `intervalSec must be a finite integer between ${MIN_INTERVAL_SEC} and ${MAX_INTERVAL_SEC} seconds`,
    }
  }
  if (!Number.isInteger(num)) {
    return {
      ok: false,
      error: 'intervalSec must be an integer number of seconds',
    }
  }
  if (num < MIN_INTERVAL_SEC || num > MAX_INTERVAL_SEC) {
    return {
      ok: false,
      error: `intervalSec must be between ${MIN_INTERVAL_SEC} and ${MAX_INTERVAL_SEC} seconds`,
    }
  }
  return { ok: true, value: num }
}

export function clampIntervalSec(raw: unknown): number {
  const num = parseFiniteNumber(raw)
  if (num === null) {
    return DEFAULT_INTERVAL_SEC
  }
  return Math.max(MIN_INTERVAL_SEC, Math.min(MAX_INTERVAL_SEC, Math.round(num)))
}

export function decomposeInterval(sec: number): { value: number; unit: IntervalUnit } {
  const safe = clampIntervalSec(sec)
  if (safe >= UNIT_MULTIPLIERS.day && safe % UNIT_MULTIPLIERS.day === 0) {
    return { value: safe / UNIT_MULTIPLIERS.day, unit: 'day' }
  }
  if (safe >= UNIT_MULTIPLIERS.hour && safe % UNIT_MULTIPLIERS.hour === 0) {
    return { value: safe / UNIT_MULTIPLIERS.hour, unit: 'hour' }
  }
  if (safe >= UNIT_MULTIPLIERS.minute && safe % UNIT_MULTIPLIERS.minute === 0) {
    return { value: safe / UNIT_MULTIPLIERS.minute, unit: 'minute' }
  }
  return { value: Math.max(1, Math.round(safe / UNIT_MULTIPLIERS.minute)), unit: 'minute' }
}

export function composeInterval(value: number, unit: IntervalUnit): number {
  if (!Number.isFinite(value)) {
    return Number.NaN
  }
  return Math.round(value * UNIT_MULTIPLIERS[unit])
}

export type IntervalParseErrorCode = 'empty' | 'format' | 'min' | 'max'

export type IntervalParseResult =
  | { ok: true; value: number }
  | { ok: false; code: IntervalParseErrorCode; error: string }

const UNIT_GROUP_PATTERN =
  'days?|d|天|日|hours?|hrs?|h|小时|时|minutes?|mins?|m|分钟|分|seconds?|secs?|s|秒钟|秒'
const FULL_INTERVAL_RE = new RegExp(
  `^(?:\\s*\\d+(?:\\.\\d+)?\\s*(?:${UNIT_GROUP_PATTERN}))+\\s*$`,
  'i'
)
const TOKEN_INTERVAL_RE = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(${UNIT_GROUP_PATTERN})`, 'gi')

function unitMultiplier(unitToken: string): number | null {
  const u = unitToken.toLowerCase()
  if (u === 'd' || u === 'day' || u === 'days' || u === '天' || u === '日') return 86400
  if (u === 'h' || u === 'hr' || u === 'hrs' || u === 'hour' || u === 'hours' || u === '小时' || u === '时') {
    return 3600
  }
  if (u === 'm' || u === 'min' || u === 'mins' || u === 'minute' || u === 'minutes' || u === '分钟' || u === '分') {
    return 60
  }
  if (u === 's' || u === 'sec' || u === 'secs' || u === 'second' || u === 'seconds' || u === '秒钟' || u === '秒') {
    return 1
  }
  return null
}

export function parseIntervalInput(raw: string): IntervalParseResult {
  const trimmed = raw.trim()
  if (!trimmed) {
    return { ok: false, code: 'empty', error: 'Interval cannot be empty' }
  }

  let totalSeconds: number
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed)
    if (!Number.isFinite(num)) {
      return { ok: false, code: 'max', error: `Interval cannot exceed ${MAX_INTERVAL_SEC} seconds` }
    }
    totalSeconds = Math.round(num * 60)
  } else {
    if (!FULL_INTERVAL_RE.test(trimmed)) {
      return { ok: false, code: 'format', error: 'Invalid interval format' }
    }
    let sum = 0
    for (const match of trimmed.matchAll(TOKEN_INTERVAL_RE)) {
      const value = Number(match[1])
      const mult = unitMultiplier(match[2])
      if (!Number.isFinite(value) || mult === null) {
        return { ok: false, code: 'format', error: 'Invalid interval format' }
      }
      sum += value * mult
    }
    if (!Number.isFinite(sum)) {
      return { ok: false, code: 'max', error: `Interval cannot exceed ${MAX_INTERVAL_SEC} seconds` }
    }
    totalSeconds = Math.round(sum)
  }

  if (totalSeconds < MIN_INTERVAL_SEC) {
    return {
      ok: false,
      code: 'min',
      error: `Interval must be at least ${MIN_INTERVAL_SEC} seconds`,
    }
  }
  if (totalSeconds > MAX_INTERVAL_SEC) {
    return {
      ok: false,
      code: 'max',
      error: `Interval cannot exceed ${MAX_INTERVAL_SEC} seconds`,
    }
  }
  return { ok: true, value: totalSeconds }
}

