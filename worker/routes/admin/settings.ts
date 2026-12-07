import { Hono } from 'hono'
import { updateGroupOrderSchema, updateSettingsSchema } from '@shared/schemas'
import { saveGlobalSettings } from '../../db/repositories'
import { parseJsonBody, type AppHonoEnv } from '../helpers'

export const adminSettingsRoutes = new Hono<AppHonoEnv>()

adminSettingsRoutes.put('/groups/order', async (c) => {
  const db = c.get('db')
  const body = await parseJsonBody(c, updateGroupOrderSchema)
  const saved = await saveGlobalSettings(db, {
    groupOrder: body.groupOrder,
    pinnedGroups: body.pinnedGroups,
  })
  return c.json({ ok: true, groupOrder: saved.groupOrder, pinnedGroups: saved.pinnedGroups })
})

adminSettingsRoutes.put('/settings', async (c) => {
  const db = c.get('db')
  const body = await parseJsonBody(c, updateSettingsSchema, 'Invalid settings payload')
  const saved = await saveGlobalSettings(db, body)
  return c.json({ ok: true, settings: saved })
})
