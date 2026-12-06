const PRIORITY_TIMEZONES = [
  'UTC',
  'Asia/Shanghai',
  'Asia/Hong_Kong',
  'Asia/Taipei',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Singapore',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Australia/Sydney',
] as const

function formatTimezoneOffset(timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'shortOffset',
    }).formatToParts(new Date())
    const offset = parts.find((p) => p.type === 'timeZoneName')?.value
    if (!offset) return timeZone
    return offset === 'GMT' ? `${timeZone} (GMT+0)` : `${timeZone} (${offset})`
  } catch {
    return timeZone
  }
}

export function buildTimezoneOptions(
  currentTimezone?: string
): Array<{ label: string; value: string }> {
  const seen = new Set<string>()
  const ordered: string[] = []

  const add = (tz: string | undefined) => {
    const trimmed = tz?.trim()
    if (!trimmed || seen.has(trimmed)) return
    seen.add(trimmed)
    ordered.push(trimmed)
  }

  for (const tz of PRIORITY_TIMEZONES) {
    add(tz)
  }

  try {
    const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone
    add(localTz)
  } catch {
    // ignore
  }

  add(currentTimezone)

  const intlAny = Intl as typeof Intl & {
    supportedValuesOf?: (key: string) => string[]
  }
  if (typeof intlAny.supportedValuesOf === 'function') {
    try {
      for (const tz of intlAny.supportedValuesOf('timeZone')) {
        add(tz)
      }
    } catch {
      // ignore
    }
  }

  return ordered.map((tz) => ({
    label: formatTimezoneOffset(tz),
    value: tz,
  }))
}
