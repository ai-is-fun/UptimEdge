export const D1_BATCH_LIMIT = 50

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function utcDayString(unixSec: number): string {
  return new Date(unixSec * 1000).toISOString().slice(0, 10)
}

export function normalizeStringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const val = item.trim()
    if (seen.has(val)) continue
    seen.add(val)
    out.push(val)
  }
  return out
}

export function chunkArray<T>(items: readonly T[], size = D1_BATCH_LIMIT): T[][] {
  if (items.length === 0) return []
  const chunks: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size))
  }
  return chunks
}

export async function runD1Batches(
  d1: D1Database,
  statements: D1PreparedStatement[],
  chunkSize = D1_BATCH_LIMIT
): Promise<void> {
  for (const chunk of chunkArray(statements, chunkSize)) {
    await d1.batch(chunk)
  }
}
