import { asc, desc, eq } from 'drizzle-orm'
import type { StatusPageGroup, StatusPageLink, StatusPageRecord } from '@shared/types'
import { createDb } from '../client'
import { statusPages, type StatusPageDbRow } from '../schema'
import { safeJsonParse } from './utils'

function mapStatusPage(row: StatusPageDbRow): StatusPageRecord {
  return {
    slug: row.slug,
    title: row.title,
    description: row.description || '',
    logoUrl: row.logoUrl || '',
    faviconUrl: row.faviconUrl || '',
    customFooter: row.customFooter || '',
    published: row.published === 1,
    isDefault: row.isDefault === 1,
    password: row.password || '',
    badgeAuthExempt: row.badgeAuthExempt !== 0,
    showPoweredBy: row.showPoweredBy !== 0,
    links: safeJsonParse<StatusPageLink[]>(row.linksJson, []),
    groups: safeJsonParse<StatusPageGroup[]>(row.groupsJson, []),
    updatedAt: row.updatedAt,
  }
}

export async function listStatusPages(d1: D1Database): Promise<StatusPageRecord[]> {
  const db = createDb(d1)
  const rows = await db
    .select()
    .from(statusPages)
    .orderBy(desc(statusPages.isDefault), asc(statusPages.slug))
    .all()
  return rows.map(mapStatusPage)
}

export async function getStatusPageBySlug(
  d1: D1Database,
  slug: string
): Promise<StatusPageRecord | null> {
  const db = createDb(d1)
  const row = await db.select().from(statusPages).where(eq(statusPages.slug, slug)).get()
  return row ? mapStatusPage(row) : null
}

export async function getDefaultStatusPage(d1: D1Database): Promise<StatusPageRecord | null> {
  const db = createDb(d1)
  const row = await db
    .select()
    .from(statusPages)
    .orderBy(desc(statusPages.isDefault), asc(statusPages.slug))
    .limit(1)
    .get()
  return row ? mapStatusPage(row) : null
}

export async function upsertStatusPage(
  d1: D1Database,
  input: Partial<StatusPageRecord> & { slug: string; title: string }
): Promise<StatusPageRecord> {
  const now = Math.floor(Date.now() / 1000)
  const slug = input.slug
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')

  const statements: D1PreparedStatement[] = []
  if (input.isDefault) {
    statements.push(d1.prepare('UPDATE status_pages SET is_default = 0'))
  }

  statements.push(
    d1
      .prepare(
        `INSERT INTO status_pages
         (slug, title, description, logo_url, favicon_url, custom_footer, published, is_default,
          password, badge_auth_exempt, show_powered_by, links_json, groups_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(slug) DO UPDATE SET
           title = excluded.title,
           description = excluded.description,
           logo_url = excluded.logo_url,
           favicon_url = excluded.favicon_url,
           custom_footer = excluded.custom_footer,
           published = excluded.published,
           is_default = excluded.is_default,
           password = excluded.password,
           badge_auth_exempt = excluded.badge_auth_exempt,
           show_powered_by = excluded.show_powered_by,
           links_json = excluded.links_json,
           groups_json = excluded.groups_json,
           updated_at = excluded.updated_at`
      )
      .bind(
        slug,
        input.title.trim(),
        input.description ?? '',
        input.logoUrl ?? '',
        input.faviconUrl ?? '',
        input.customFooter ?? '',
        input.published !== false ? 1 : 0,
        input.isDefault ? 1 : 0,
        input.password ?? '',
        input.badgeAuthExempt !== false ? 1 : 0,
        input.showPoweredBy !== false ? 1 : 0,
        JSON.stringify(input.links ?? []),
        JSON.stringify(input.groups ?? []),
        now
      )
  )

  if (input.isDefault) {
    statements.push(
      d1
        .prepare(
          'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
        )
        .bind('defaultStatusPageSlug', slug)
    )
  }

  await d1.batch(statements)
  return (await getStatusPageBySlug(d1, slug))!
}

export async function deleteStatusPage(d1: D1Database, slug: string): Promise<void> {
  const existing = await getStatusPageBySlug(d1, slug)
  if (!existing) return

  const statements: D1PreparedStatement[] = [
    d1.prepare('DELETE FROM status_pages WHERE slug = ?').bind(slug),
  ]

  if (existing.isDefault) {
    const allPages = await listStatusPages(d1)
    const fallback = allPages.find((p) => p.slug !== slug)
    if (fallback) {
      statements.push(
        d1.prepare('UPDATE status_pages SET is_default = 1 WHERE slug = ?').bind(fallback.slug),
        d1
          .prepare(
            'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
          )
          .bind('defaultStatusPageSlug', fallback.slug)
      )
    }
  }

  await d1.batch(statements)
}
