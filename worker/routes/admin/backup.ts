import { Hono } from 'hono'
import { z } from 'zod'
import {
  fullBackupImportSchema,
  normalizeWebDavConfig,
  webDavConfigPatchSchema,
  webDavFileActionSchema,
  webDavRequestSchema,
} from '@shared/schemas'
import type { FullBackupPayload } from '@shared/types'
import {
  exportFullBackup,
  getGlobalSettings,
  importFullBackup,
  saveGlobalSettings,
  updateWebDavBackupStatus,
} from '../../db/repositories'
import {
  deleteWebDavBackup,
  downloadWebDavBackup,
  listWebDavBackups,
  testWebDavConnection,
  uploadBackupToWebDav,
} from '../../services/webdav'
import { parseJsonBody, readOptionalJson, type AppHonoEnv } from '../helpers'

export const adminBackupRoutes = new Hono<AppHonoEnv>()

const webDavConfigBodySchema = z.object({
  webdav: webDavConfigPatchSchema,
})

adminBackupRoutes.get('/backup', async (c) => {
  const db = c.get('db')
  const rawInclude = c.req.query('includeSecrets')
  const includeSecrets = rawInclude === '1' || rawInclude === 'true'
  const backup = await exportFullBackup(db, { includeSecrets })
  return c.json(backup, 200, { 'Cache-Control': 'no-store' })
})

adminBackupRoutes.post('/backup/import', async (c) => {
  const db = c.get('db')
  const body = await parseJsonBody(c, fullBackupImportSchema, 'Invalid backup JSON')
  await importFullBackup(db, body as Partial<FullBackupPayload>)
  return c.json({ ok: true })
})

adminBackupRoutes.put('/backup/webdav/config', async (c) => {
  const db = c.get('db')
  const body = await parseJsonBody(c, webDavConfigBodySchema, 'webdav config payload is required')
  const saved = await saveGlobalSettings(db, { webdav: body.webdav })
  return c.json({ ok: true, webdav: saved.webdav })
})

adminBackupRoutes.post('/backup/webdav/test', async (c) => {
  const db = c.get('db')
  const raw = await readOptionalJson(c)
  const parsed = webDavRequestSchema.safeParse(raw ?? {})
  const current = await getGlobalSettings(db)
  const cfg = parsed.success
    ? normalizeWebDavConfig({ ...current.webdav, ...parsed.data.webdav }, current.webdav)
    : current.webdav
  if (!cfg.url.trim()) {
    return c.json({ error: 'WebDAV URL is required' }, 400)
  }
  try {
    const result = await testWebDavConnection(cfg, c.env)
    return c.json(result)
  } catch (err: unknown) {
    return c.json({
      ok: false,
      status: 0,
      message: err instanceof Error ? err.message : String(err),
    })
  }
})

adminBackupRoutes.post('/backup/webdav/push', async (c) => {
  const db = c.get('db')
  const raw = await readOptionalJson(c)
  const parsed = webDavRequestSchema.safeParse(raw ?? {})
  let current = await getGlobalSettings(db)
  if (parsed.success && parsed.data.save && parsed.data.webdav) {
    current = await saveGlobalSettings(db, { webdav: parsed.data.webdav })
  }
  const cfg =
    parsed.success && parsed.data.webdav
      ? normalizeWebDavConfig({ ...current.webdav, ...parsed.data.webdav }, current.webdav)
      : current.webdav
  if (!cfg.url.trim()) {
    return c.json({ error: 'WebDAV URL is required' }, 400)
  }

  const nowSec = Math.floor(Date.now() / 1000)
  try {
    const backup = await exportFullBackup(db, { includeSecrets: false })
    const res = await uploadBackupToWebDav(cfg, backup, c.env)
    const webdav = await updateWebDavBackupStatus(db, {
      lastBackupAt: nowSec,
      lastBackupAttemptAt: nowSec,
      lastBackupStatus: 'ok',
      lastBackupMessage: res.filename,
    })
    return c.json({ ok: true, ...res, webdav })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    const webdav = await updateWebDavBackupStatus(db, {
      lastBackupAt: current.webdav.lastBackupAt,
      lastBackupAttemptAt: nowSec,
      lastBackupStatus: 'error',
      lastBackupMessage: msg,
    })
    return c.json({ error: msg, webdav }, 502)
  }
})

adminBackupRoutes.post('/backup/webdav/list', async (c) => {
  const db = c.get('db')
  const raw = await readOptionalJson(c)
  const parsed = webDavRequestSchema.safeParse(raw ?? {})
  const current = await getGlobalSettings(db)
  const cfg =
    parsed.success && parsed.data.webdav
      ? normalizeWebDavConfig({ ...current.webdav, ...parsed.data.webdav }, current.webdav)
      : current.webdav
  if (!cfg.url.trim()) {
    return c.json({ error: 'WebDAV URL is required' }, 400)
  }
  try {
    const files = await listWebDavBackups(cfg, c.env)
    return c.json({ ok: true, files })
  } catch (err: unknown) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502)
  }
})

adminBackupRoutes.post('/backup/webdav/restore', async (c) => {
  const db = c.get('db')
  const body = await parseJsonBody(c, webDavFileActionSchema, 'Backup filename is required')
  const current = await getGlobalSettings(db)
  const cfg = body.webdav
    ? normalizeWebDavConfig({ ...current.webdav, ...body.webdav }, current.webdav)
    : current.webdav
  if (!cfg.url.trim()) {
    return c.json({ error: 'WebDAV URL is required' }, 400)
  }
  try {
    const payload = await downloadWebDavBackup(cfg, body.filename, c.env)
    await importFullBackup(db, payload)
    return c.json({ ok: true })
  } catch (err: unknown) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502)
  }
})

adminBackupRoutes.post('/backup/webdav/delete', async (c) => {
  const db = c.get('db')
  const body = await parseJsonBody(c, webDavFileActionSchema, 'Backup filename is required')
  const current = await getGlobalSettings(db)
  const cfg = body.webdav
    ? normalizeWebDavConfig({ ...current.webdav, ...body.webdav }, current.webdav)
    : current.webdav
  if (!cfg.url.trim()) {
    return c.json({ error: 'WebDAV URL is required' }, 400)
  }
  try {
    await deleteWebDavBackup(cfg, body.filename, c.env)
    return c.json({ ok: true })
  } catch (err: unknown) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502)
  }
})
