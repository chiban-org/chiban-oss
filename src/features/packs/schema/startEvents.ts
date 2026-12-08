import { z } from 'zod'

export const EventKeySchema = z
  .string()
  .regex(/^[a-z][a-z0-9_.]*$/)
  .refine((key) => !key.includes('..') && !key.endsWith('.'))
export const StartEventSchema = EventKeySchema
export type StartEvent = string
