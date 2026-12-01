import { z } from 'zod'
import type { BoardKind } from './boards'
import type { BoardKindNames } from './statePack'

export const BOARD_FUNCTIONS = ['planning', 'appeals', 'advisory'] as const
export type BoardFunction = (typeof BOARD_FUNCTIONS)[number]

export const UNIQUE_BOARD_FUNCTIONS = ['planning', 'appeals'] as const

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

export function boardKindNamesOf(types: readonly BoardType[]): Record<BoardKind, BoardKindNames> {
  return Object.fromEntries(
    types.map((t) => [
      t.key,
      {
        label: t.label,
        defaultShortName: t.defaultShortName,
        shortLabel: t.shortLabel,
        abbreviation: t.abbreviation,
        description: t.description,
      },
    ]),
  ) as Record<BoardKind, BoardKindNames>
}
