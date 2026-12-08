import type { StatePack } from '@/features/packs/schema'
import { XX_BUILT_PACKS } from './vocabularyBuilt'

const MODULES = import.meta.glob<Record<string, unknown>>(
  [
    './**/*.ts',
    '!./**/*.test.ts',
    '!./vocabulary*.ts',
    '!./vocabulary/*ExportTopUps.ts',
    '!./vocabulary/exportTopUps.ts',
  ],
  { eager: true },
)

function isPack(value: unknown): value is StatePack {
  return typeof value === 'object' && value !== null && 'manifest' in value && 'docsSlug' in value
}

export const XX_VOCABULARY_PACKS: readonly StatePack[] = [
  ...new Set([
    ...Object.values(MODULES).flatMap((m) => Object.values(m).filter(isPack)),
    ...XX_BUILT_PACKS,
  ]),
]
