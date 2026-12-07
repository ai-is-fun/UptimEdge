import { z } from 'zod'

export const notificationChannelTypeSchema = z.enum([
  'telegram',
  'discord',
  'feishu',
  'dingtalk',
  'wecom',
  'slack',
  'bark',
  'webhook',
])

export const notificationChannelConfigSchema = z
  .object({
    botToken: z.string().optional(),
    chatId: z.string().optional(),
    webhookUrl: z.string().optional(),
    serverUrl: z.string().optional(),
    deviceKey: z.string().optional(),
    url: z.string().optional(),
    method: z.enum(['GET', 'POST', 'PUT', 'PATCH']).optional(),
    payloadType: z.enum(['json', 'x-www-form-urlencoded', 'param']).optional(),
    headers: z.record(z.string(), z.string()).optional(),
    payload: z.record(z.string(), z.unknown()).optional(),
    timeoutMs: z.coerce.number().finite().min(500).max(30000).optional(),
  })
  .passthrough()

export const upsertNotificationChannelSchema = z.object({
  id: z.string().trim().optional(),
  name: z.string().trim().min(1, 'Channel name is required'),
  type: notificationChannelTypeSchema,
  active: z.boolean().optional(),
  isDefault: z.boolean().optional(),
  config: notificationChannelConfigSchema.default({}),
})

export const testNotificationChannelSchema = z.object({
  channel: z.object({
    id: z.string().optional().default('test'),
    name: z.string().optional().default('Test Channel'),
    type: notificationChannelTypeSchema,
    active: z.boolean().optional().default(true),
    isDefault: z.boolean().optional().default(false),
    config: notificationChannelConfigSchema.default({}),
    createdAt: z.number().optional().default(0),
  }),
})
