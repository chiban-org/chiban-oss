import type { Tx } from '@/db/client'
import { enteredBy } from '@/features/lifecycle/entered'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import type { MoveError } from '@/features/lifecycle/runner/types'
import { ACKNOWLEDGED_OUTCOME, afterRecordsMove } from '@/features/rtk/recordsMoveEffects'
import { err, ok, type Result } from '@/types/result'
import { ownedByPurpose } from './ownedByPurpose'
import type { CaseKindHook, PendingMove } from './registry'

const RECORDS_REQUEST_OWNERS = new Map<MovePurpose, string>([
  ['respond', 'Record the response from the request page.'],
  ['release', 'Record the release from the request page.'],
  ['deny', 'Record the denial from the request page.'],
  ['close', 'Close the request from the request page.'],
  ['withdraw', 'Record the withdrawal from the request page.'],
])

const ANSWERS_AN_ACKNOWLEDGEMENT: readonly MovePurpose[] = ['respond', 'release']

async function onlyAfterAcknowledgement(
  tx: Tx,
  move: PendingMove,
): Promise<Result<void, MoveError>> {
  const purpose = move.transition.purpose
  if (purpose === undefined || !ANSWERS_AN_ACKNOWLEDGEMENT.includes(purpose)) return ok(undefined)
  if (move.fromCategory !== 'decided') return ok(undefined)
  const entered = await enteredBy(tx, move.case)
  return entered?.outcome === ACKNOWLEDGED_OUTCOME ? ok(undefined) : err('condition_unmet')
}

export const RECORDS_REQUEST_HOOK: CaseKindHook = {
  recorderCapability: () => 'rtk.manage',
  beforeMove: (tx, move) => onlyAfterAcknowledgement(tx, move),
  async afterMove(tx, move, signal) {
    await afterRecordsMove(tx, move, signal)
    return ok(undefined)
  },
  ownedMoveCopy: ownedByPurpose(RECORDS_REQUEST_OWNERS),
}
