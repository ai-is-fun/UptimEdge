import type { z } from 'zod'
import type {
  reorderMonitorsSchema,
  testMonitorSchema,
  upsertMonitorSchema,
} from '@shared/schemas/monitor'
import type { AdminMonitorDetailResponse, CheckExecutionResult, MonitorRecord } from '@shared/types'
import type { RunChecksSummary } from './admin'
import { apiRequest } from './client'

export type UpsertMonitorPayload = z.input<typeof upsertMonitorSchema>
export type TestMonitorPayload = z.input<typeof testMonitorSchema>
export type ReorderMonitorItem = z.input<typeof reorderMonitorsSchema>['items'][number]

export function fetchMonitorDetail(
  id: string,
  signal?: AbortSignal
): Promise<AdminMonitorDetailResponse> {
  return apiRequest<AdminMonitorDetailResponse>(`/api/admin/monitors/${encodeURIComponent(id)}`, {
    signal,
  })
}

export function createMonitor(
  payload: UpsertMonitorPayload
): Promise<{ ok: boolean; monitor: MonitorRecord }> {
  return apiRequest<{ ok: boolean; monitor: MonitorRecord }>('/api/admin/monitors', {
    method: 'POST',
    json: payload,
  })
}

export function updateMonitor(
  id: string,
  payload: UpsertMonitorPayload
): Promise<{ ok: boolean; monitor: MonitorRecord }> {
  return apiRequest<{ ok: boolean; monitor: MonitorRecord }>(
    `/api/admin/monitors/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      json: payload,
    }
  )
}

export function testMonitor(
  payload: TestMonitorPayload
): Promise<{ ok: boolean; result: CheckExecutionResult }> {
  return apiRequest<{ ok: boolean; result: CheckExecutionResult }>('/api/admin/monitors/test', {
    method: 'POST',
    json: payload,
  })
}

export function deleteMonitor(id: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(`/api/admin/monitors/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function toggleMonitorActive(
  id: string,
  active?: boolean
): Promise<{ ok: boolean; monitor: MonitorRecord }> {
  return apiRequest<{ ok: boolean; monitor: MonitorRecord }>(
    `/api/admin/monitors/${encodeURIComponent(id)}/toggle`,
    {
      method: 'POST',
      json: active === undefined ? {} : { active },
    }
  )
}

export function toggleMonitorPinned(
  id: string,
  pinned?: boolean
): Promise<{ ok: boolean; monitor: MonitorRecord }> {
  return apiRequest<{ ok: boolean; monitor: MonitorRecord }>(
    `/api/admin/monitors/${encodeURIComponent(id)}/pin`,
    {
      method: 'POST',
      json: pinned === undefined ? {} : { pinned },
    }
  )
}

export function checkMonitorNow(id: string): Promise<{ ok: boolean; summary: RunChecksSummary }> {
  return apiRequest<{ ok: boolean; summary: RunChecksSummary }>(
    `/api/admin/monitors/${encodeURIComponent(id)}/check`,
    {
      method: 'POST',
    }
  )
}

export function cloneMonitor(id: string): Promise<{ ok: boolean; monitor: MonitorRecord }> {
  return apiRequest<{ ok: boolean; monitor: MonitorRecord }>(
    `/api/admin/monitors/${encodeURIComponent(id)}/clone`,
    {
      method: 'POST',
    }
  )
}

export function clearMonitorHeartbeats(id: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(`/api/admin/monitors/${encodeURIComponent(id)}/clear`, {
    method: 'POST',
  })
}

export function reorderMonitors(items: ReorderMonitorItem[]): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>('/api/admin/monitors/reorder', {
    method: 'POST',
    json: { items },
  })
}
