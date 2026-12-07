import { z } from 'zod'

export const statusPageLinkSchema = z.object({
  label: z.string(),
  url: z.string(),
  highlight: z.boolean().optional(),
})

export const statusPageGroupSchema = z.object({
  name: z.string(),
  monitorIds: z.array(z.string()),
})

const statusPageSharedFields = {
  title: z.string().trim().min(1, 'Title is required'),
  description: z.string().optional(),
  logoUrl: z.string().optional(),
  faviconUrl: z.string().optional(),
  customFooter: z.string().optional(),
  published: z.boolean().optional(),
  isDefault: z.boolean().optional(),
  password: z.string().optional(),
  badgeAuthExempt: z.boolean().optional(),
  showPoweredBy: z.boolean().optional(),
  links: z.array(statusPageLinkSchema).optional(),
  groups: z.array(statusPageGroupSchema).optional(),
}

export const createStatusPageSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(1, 'Status page slug and title are required')
    .transform((s) => s.toLowerCase().replace(/[^a-z0-9_-]/g, '-'))
    .refine((s) => s.replace(/-/g, '').length > 0 || s.length > 0, 'Invalid status page slug'),
  ...statusPageSharedFields,
})

export const updateStatusPageSchema = z.object({
  ...statusPageSharedFields,
})

export const unlockStatusPageSchema = z.object({
  password: z.string().default(''),
})
