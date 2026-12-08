import { z } from 'zod'

export const OUTCOME_KEY = /^[a-z][a-z0-9_]*$/

export const OutcomeList = z
  .array(z.string().regex(OUTCOME_KEY))
  .min(1)
  .refine((list) => new Set(list).size === list.length, { message: 'outcomes must be unique' })
