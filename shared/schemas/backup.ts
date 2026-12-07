import { z } from 'zod'
import { upsertNotificationChannelSchema } from './channel'
import { upsertMaintenanceSchema } from './maintenance'
import { upsertMonitorSchema } from './monitor'
import { updateSettingsSchema } from './settings'
import { createStatusPageSchema } from './status-page'

export const fullBackupImportSchema = z
  .object({
    schemaVersion: z.number().optional(),
    exportedAt: z.string().optional(),
    redacted: z.boolean().optional(),
    settings: updateSettingsSchema.optional(),
    monitors: z
      .array(
        upsertMonitorSchema.extend({
          id: z.string().optional(),
          currentStatus: z.number().optional(),
          lastCheckedAt: z.number().optional(),
          lastStatusChangeAt: z.number().optional(),
          lastPushAt: z.number().optional(),
          createdAt: z.number().optional(),
          updatedAt: z.number().optional(),
        })
      )
      .optional(),
    notificationChannels: z
      .array(
        upsertNotificationChannelSchema.extend({
          id: z.string().optional(),
          createdAt: z.number().optional(),
        })
      )
      .optional(),
    statusPages: z
      .array(
        createStatusPageSchema.extend({
          updatedAt: z.number().optional(),
        })
      )
      .optional(),
    maintenances: z
      .array(
        upsertMaintenanceSchema.safeExtend({
          createdAt: z.number().optional(),
        })
      )
      .optional(),
  })
  .refine(
    (obj) =>
      obj.settings !== undefined ||
      obj.monitors !== undefined ||
      obj.notificationChannels !== undefined ||
      obj.statusPages !== undefined ||
      obj.maintenances !== undefined,
    { message: 'Backup JSON must include at least one valid section' }
  )
