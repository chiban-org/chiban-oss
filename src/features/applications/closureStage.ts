import {
  hasResult,
  isOpenStanding,
  type StandingColumns,
  standingOf,
} from '@/features/inspections/standing'
import type { ClosureStage } from './plan/planTypes'

export interface FinalRow extends StandingColumns {
  id: string
  isFinal: boolean
  resultRecordedAt: Date | null
}

export interface ClosureOutcome {
  stage: ClosureStage
  reinspectId: string | null
}

function recordedAt(row: FinalRow): number {
  return row.resultRecordedAt?.getTime() ?? 0
}

export function closureStage(
  rows: readonly FinalRow[],
  reinspectable: ReadonlySet<string>,
): ClosureOutcome {
  const finals = rows.filter((r) => r.isFinal)
  if (finals.some((r) => isOpenStanding(standingOf(r)))) return { stage: 'open', reinspectId: null }
  const latest = finals
    .filter((r) => hasResult(standingOf(r)))
    .sort((a, b) => recordedAt(a) - recordedAt(b))
    .at(-1)
  if (latest === undefined) return { stage: 'none', reinspectId: null }
  if (standingOf(latest) === 'passed') return { stage: 'passed', reinspectId: null }
  return { stage: 'failed', reinspectId: reinspectable.has(latest.id) ? latest.id : null }
}

export function finalChecklistLabel(
  checklists: readonly { label: string; final: boolean }[],
): string | null {
  return checklists.find((c) => c.final)?.label ?? null
}
