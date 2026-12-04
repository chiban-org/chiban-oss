import { z } from 'zod'
import type { CalendarAccountInput } from '@/features/calendar/calendarAccounts'

function Optional<T extends z.ZodType>(schema: T) {
  return z.preprocess(
    (value) =>
      typeof value === 'string' ? (value.trim() === '' ? undefined : value.trim()) : value,
    schema.optional(),
  )
}

const CalendarSchema = z.object({
  userId: z.uuid(),
  kind: z.enum(['ics_email', 'graph']),
  email: z.email(),
  graphUserId: Optional(z.string().max(320)),
})

const AccountSchema = z.object({
  tenantId: z.string().trim().min(1).max(200),
  clientId: z.string().trim().min(1).max(200),
  clientSecret: z.string().min(1).max(500),
})

function entries(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of formData.entries()) if (typeof value === 'string') out[key] = value
  return out
}

export function parseCalendarForm(formData: FormData) {
  const parsed = CalendarSchema.safeParse(entries(formData))
  if (!parsed.success) return null
  const { graphUserId, ...rest } = parsed.data
  return { ...rest, ...(graphUserId === undefined ? {} : { graphUserId }) }
}

export function parseAccountForm(formData: FormData): CalendarAccountInput | null {
  const parsed = AccountSchema.safeParse(entries(formData))
  return parsed.success ? parsed.data : null
}
