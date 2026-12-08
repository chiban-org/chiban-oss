import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx } from '@/db/client'
import type { CitationRow } from '@/db/schema'
import { citationRef } from '@/features/citations/citationCase'
import { enteredBy } from '@/features/lifecycle/entered'
import { pinnedLifecycle, stateOf } from '@/features/lifecycle/pinnedLifecycle'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { loadPack } from '@/features/packs/loadPack'
import type { Lifecycle } from '@/features/packs/schema'

export const CITATION_STAGES = [
  'awaiting_response',
  'awaiting_hearing',
  'paid',
  'final_order',
  'withdrawn',
] as const

export type CitationStage = (typeof CITATION_STAGES)[number]

type PinnedCitation = Pick<CitationRow, 'id' | 'state' | 'lifecycleKey' | 'lifecycleVersion'>

function lifecycleOf(row: PinnedCitation): Lifecycle {
  if (row.lifecycleKey === null || row.lifecycleVersion === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'A citation has no lifecycle', { citationId: row.id })
  }
  return pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
}

function offers(lifecycle: Lifecycle, state: string, purpose: MovePurpose): boolean {
  return lifecycle.transitions.some((t) => t.purpose === purpose && [t.from].flat().includes(state))
}

export async function citationStageOf(db: DbOrTx, row: PinnedCitation): Promise<CitationStage> {
  const lifecycle = lifecycleOf(row)
  const { category } = stateOf(lifecycle, row.state)
  if (category === 'closed_approved') return 'paid'
  if (category === 'closed_other' || category === 'closed_denied') {
    const entered = await enteredBy(db, citationRef(row.id))
    return entered?.purpose === 'withdraw' ? 'withdrawn' : 'final_order'
  }
  return offers(lifecycle, row.state, 'respond') ? 'awaiting_response' : 'awaiting_hearing'
}

export function citationStateLabel(row: PinnedCitation): string {
  return stateOf(lifecycleOf(row), row.state).label
}

export function isOpenStage(stage: CitationStage): boolean {
  return stage === 'awaiting_response' || stage === 'awaiting_hearing'
}

export function citationStatesEnteredBy(purpose: MovePurpose): string[] {
  const states = (loadPack().lifecycles ?? [])
    .filter((l) => l.caseKind === 'citation')
    .flatMap((l) => l.transitions.filter((t) => t.purpose === purpose))
    .flatMap((t) =>
      t.to === undefined ? [] : typeof t.to === 'string' ? [t.to] : Object.values(t.to),
    )
  return [...new Set(states)]
}
