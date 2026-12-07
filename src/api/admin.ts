import type {
  AdminMonitorOverviewItem,
  GlobalSettings,
  MaintenanceRecord,
  NotificationChannel,
  StatusPageRecord,
} from '@shared/types'
import { apiRequest } from './client'

export interface AdminStatusResponse {
  configured: boolean
  authenticated: boolean
  secretKeys: string[]
}

export interface AdminDashboardResponse {
  monitors: AdminMonitorOverviewItem[]
  notificationChannels: NotificationChannel[]
  statusPages: StatusPageRecord[]
  maintenances: MaintenanceRecord[]
  settings: GlobalSettings
  secretKeys: string[]
  globalSitePasswordSet: boolean
}

export interface RunChecksSummary {
  checkedCount: number
  upCount: number
  downCount: number
  pendingCount: number
  maintenanceCount: number
}

export function fetchAdminStatus(): Promise<AdminStatusResponse> {
  return apiRequest<AdminStatusResponse>('/api/admin/status')
}

export function loginAdmin(password: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>('/api/admin/login', {
    method: 'POST',
    json: { password },
  })
}

export function logoutAdmin(): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>('/api/admin/logout', {
    method: 'POST',
  })
}

export function fetchAdminDashboard(): Promise<AdminDashboardResponse> {
  return apiRequest<AdminDashboardResponse>('/api/admin/dashboard')
}

export function runAllChecks(): Promise<{ ok: boolean; summary: RunChecksSummary }> {
  return apiRequest<{ ok: boolean; summary: RunChecksSummary }>('/api/admin/run-checks', {
    method: 'POST',
  })
}

export function clearAllHeartbeats(): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>('/api/admin/clear-all-heartbeats', {
    method: 'POST',
  })
}
