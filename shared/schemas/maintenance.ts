import { z } from 'zod'

export const maintenanceColorSchema = z.enum(['amber', 'blue', 'red', 'emerald', 'slate'])

export const upsertMaintenanceSchema = z
  .object({
    id: z.string().trim().optional(),
    title: z.string().trim().min(1, 'Title, description, and start time are required'),
    body: z.string().trim().min(1, 'Title, description, and start time are required'),
    statusPageSlug: z.string().optional(),
    monitorIds: z.array(z.string()).optional(),
    startAt: z.coerce.number().finite().positive('Valid start time is required'),
    endAt: z.coerce.number().finite().positive().nullable().optional(),
    color: maintenanceColorSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (data.endAt !== null && data.endAt !== undefined && data.endAt <= data.startAt) {
      ctx.addIssue({
        code: 'custom',
        path: ['endAt'],
        message: 'End time must be after start time',
      })
    }
  })
