import { z } from 'zod'

export const BOARD_FUNCTIONS = [
  'planning',
  'appeals',
  'advisory',
  'legislative',
  'enforcement',
] as const
export type BoardFunction = (typeof BOARD_FUNCTIONS)[number]

export const UNIQUE_BOARD_FUNCTIONS = ['planning', 'appeals'] as const

export const NON_DECIDING_BOARD_FUNCTIONS = ['advisory', 'enforcement'] as const

export const BoardTypeSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]*$/),
  function: z.enum(BOARD_FUNCTIONS),
  article: z.enum(['a', 'an']),
  label: z.string().min(1),
  defaultShortName: z.string().min(1),
  shortLabel: z.string().min(1),
  abbreviation: z.string().min(1),
  description: z.string().min(1),
})
export type BoardType = z.infer<typeof BoardTypeSchema>
