import type { DbOrTx } from '@/db/client'
import { enteredBy } from '@/features/lifecycle/entered'
import { pinnedLifecycle, stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { isTerminalCategory } from '@/features/lifecycle/runner/categories'
import { loadPack } from '@/features/packs/loadPack'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { requestRef } from '@/features/rtk/recordsMove'
import { ACKNOWLEDGED_OUTCOME } from '@/features/rtk/recordsMoveEffects'

export type RequestStage =
  | 'unanswered'
  | 'time_stated'
  | 'acknowledged'
  | 'answered'
  | 'town_closed'
  | 'requester_withdrew'

export interface StagedRow {
  stateCategory: StateCategory
  firstResponseKind: string | null
}

export function acknowledgedOnly(row: StagedRow): boolean {
  return row.stateCategory === 'decided' && row.firstResponseKind === ACKNOWLEDGED_OUTCOME
}

export function requestEnded(row: Pick<StagedRow, 'stateCategory'>): boolean {
  return isTerminalCategory(row.stateCategory)
}

export function requestStageOf(
  row: StagedRow,
  facts: { withdrawn: boolean; timeStated: boolean },
): RequestStage {
  if (requestEnded(row)) return facts.withdrawn ? 'requester_withdrew' : 'town_closed'
  if (row.stateCategory === 'decided') return acknowledgedOnly(row) ? 'acknowledged' : 'answered'
  return facts.timeStated ? 'time_stated' : 'unanswered'
}

export async function requestWithdrawn(db: DbOrTx, requestId: string): Promise<boolean> {
  return (await enteredBy(db, requestRef(requestId)))?.purpose === 'withdraw'
}

export function requestStateLabel(row: {
  lifecycleKey: string | null
  lifecycleVersion: number | null
  state: string
}): string {
  if (row.lifecycleKey === null || row.lifecycleVersion === null) return row.state
  return stateOf(pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion), row.state)
    .label
}
