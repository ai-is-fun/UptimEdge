import { Hono } from 'hono'
import type { AppHonoEnv } from '../helpers'
import { adminAuthRoutes } from './auth'
import { adminBackupRoutes } from './backup'
import { adminChannelsRoutes } from './channels'
import { adminDashboardRoutes } from './dashboard'
import { adminMaintenancesRoutes } from './maintenances'
import { requireAdmin } from './middleware'
import { adminMonitorsRoutes } from './monitors'
import { adminSettingsRoutes } from './settings'
import { adminStatusPagesRoutes } from './status-pages'

export const adminRoutes = new Hono<AppHonoEnv>()

// Public / pre-auth admin routes (do not require DB or admin session)
adminRoutes.route('/', adminAuthRoutes)

// Protected admin routes
adminRoutes.use('/*', requireAdmin)
adminRoutes.route('/', adminDashboardRoutes)
adminRoutes.route('/monitors', adminMonitorsRoutes)
adminRoutes.route('/notifications', adminChannelsRoutes)
adminRoutes.route('/status-pages', adminStatusPagesRoutes)
adminRoutes.route('/maintenances', adminMaintenancesRoutes)
adminRoutes.route('/', adminSettingsRoutes)
adminRoutes.route('/', adminBackupRoutes)
