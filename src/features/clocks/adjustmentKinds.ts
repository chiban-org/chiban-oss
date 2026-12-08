import type { ClockRule } from '@/features/packs/schema'

export const ADJUSTMENT_KINDS = [
  'extension',
  'waiver',
  'renewal',
  'tolling',
  'statutory_exception',
  'statutory_floor',
] as const

export const CLOCK_ADJUSTMENT_KINDS = [...ADJUSTMENT_KINDS, 'version_election'] as const

export type AdjustmentKind = (typeof ADJUSTMENT_KINDS)[number]
export type ClockAdjustmentKind = (typeof CLOCK_ADJUSTMENT_KINDS)[number]

export const MAX_ADJUSTMENT_DAYS = 365

export const ADJUSTMENT_KIND_LABELS: ReadonlyMap<AdjustmentKind, string> = new Map([
  ['extension', 'Extension'],
  ['waiver', 'Waiver'],
  ['renewal', 'Renewal'],
  ['tolling', 'Tolling'],
  ['statutory_exception', 'Statutory exception'],
  ['statutory_floor', 'Statutory minimum'],
])

const ENGINE_KIND_LABELS: ReadonlyMap<ClockAdjustmentKind, string> = new Map([
  ['version_election', 'Recomputed on an election of rules'],
])

const ENGINE_ONLY: readonly ClockAdjustmentKind[] = ['version_election']

export function adjustmentKindLabel(kind: string): string {
  return (
    ADJUSTMENT_KIND_LABELS.get(kind as AdjustmentKind) ??
    ENGINE_KIND_LABELS.get(kind as ClockAdjustmentKind) ??
    kind
  )
}

export function adjustmentAllowed(rule: ClockRule, kind: ClockAdjustmentKind): boolean {
  if (ENGINE_ONLY.includes(kind)) return true
  return (
    rule.allowedAdjustments === undefined ||
    (rule.allowedAdjustments as readonly ClockAdjustmentKind[]).includes(kind)
  )
}
