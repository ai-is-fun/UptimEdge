import { desc, eq, or } from 'drizzle-orm'
import type { MaintenanceRecord } from '@shared/types'
import { generateRandomToken } from '../../auth'
import { createDb } from '../client'
import { maintenances, type MaintenanceDbRow } from '../schema'
import { safeJsonParse } from './utils'

function mapMaintenance(row: MaintenanceDbRow): MaintenanceRecord {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    statusPageSlug: row.statusPageSlug || '',
    monitorIds: safeJsonParse<string[]>(row.monitorIdsJson, []),
    startAt: row.startAt,
    endAt: row.endAt ?? null,
    color: (row.color as MaintenanceRecord['color']) || 'amber',
    createdAt: row.createdAt,
  }
}

export async function listMaintenances(
  d1: D1Database,
  statusPageSlug?: string
): Promise<MaintenanceRecord[]> {
  const db = createDb(d1)
  const rows = statusPageSlug
    ? await db
        .select()
        .from(maintenances)
        .where(
          or(eq(maintenances.statusPageSlug, ''), eq(maintenances.statusPageSlug, statusPageSlug))
        )
        .orderBy(desc(maintenances.startAt))
        .all()
    : await db.select().from(maintenances).orderBy(desc(maintenances.startAt)).all()
  return rows.map(mapMaintenance)
}

export async function getMaintenanceById(
  d1: D1Database,
  id: string
): Promise<MaintenanceRecord | null> {
  const db = createDb(d1)
  const row = await db.select().from(maintenances).where(eq(maintenances.id, id)).get()
  return row ? mapMaintenance(row) : null
}

export async function getActiveMaintenanceMonitorIds(
  d1: D1Database,
  nowSec: number
): Promise<Set<string>> {
  const { results } = await d1
    .prepare(
      `SELECT monitor_ids_json FROM maintenances
       WHERE start_at <= ? AND (end_at IS NULL OR end_at >= ?)`
    )
    .bind(nowSec, nowSec)
    .all<{ monitor_ids_json: string }>()

  const set = new Set<string>()
  for (const row of results) {
    for (const id of safeJsonParse<string[]>(row.monitor_ids_json, [])) {
      set.add(id)
    }
  }
  return set
}

export type UpsertMaintenanceInput = {
  id?: string
  title: string
  body: string
  statusPageSlug?: string
  monitorIds?: string[]
  startAt: number
  endAt?: number | null
  color?: MaintenanceRecord['color']
}

export async function upsertMaintenance(
  d1: D1Database,
  input: UpsertMaintenanceInput,
  existingId?: string
): Promise<MaintenanceRecord> {
  const db = createDb(d1)
  const now = Math.floor(Date.now() / 1000)
  const id = existingId || input.id?.trim() || `mnt_${generateRandomToken(6)}`
  const monitorIdsJson = JSON.stringify(input.monitorIds ?? [])
  const statusPageSlug = input.statusPageSlug?.trim() ?? ''
  const startAt = Math.round(input.startAt)
  const endAt = input.endAt ? Math.round(input.endAt) : null
  const color = input.color || 'amber'

  await db
    .insert(maintenances)
    .values({
      id,
      title: input.title.trim(),
      body: input.body.trim(),
      statusPageSlug,
      monitorIdsJson,
      startAt,
      endAt,
      color,
      createdAt: now,
    })
    .onConflictDoUpdate({
      target: maintenances.id,
      set: {
        title: input.title.trim(),
        body: input.body.trim(),
        statusPageSlug,
        monitorIdsJson,
        startAt,
        endAt,
        color,
      },
    })

  return (await getMaintenanceById(d1, id))!
}

export async function deleteMaintenance(d1: D1Database, id: string): Promise<void> {
  const db = createDb(d1)
  await db.delete(maintenances).where(eq(maintenances.id, id))
}
