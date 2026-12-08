import { eq } from 'drizzle-orm'
import type { Capability } from '@/constants/capabilities'
import type { Tx } from '@/db/client'
import { enforcementCases } from '@/db/schema'
import { toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import { caseDisclosureReady, clearedCaseFields } from '@/features/enforcement/caseDisclosure'
import { caseMoveBlock, caseMoveInput } from '@/features/enforcement/caseMoveChecks'
import { stateOf } from '@/features/lifecycle/pinnedLifecycle'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { recordSystemEvent } from '@/features/records/recordEvents'
import { err, ok, type Result } from '@/types/result'
import type { MoveError } from '../runner/types'
import { ownedByPurpose } from './ownedByPurpose'
import type { CaseKindHook, PendingMove, RecordedMove } from './registry'

const CASE_PAGE = 'from the enforcement case page'

export const ENFORCEMENT_CASE_OWNERS: ReadonlyMap<MovePurpose, string> = new Map<
  MovePurpose,
  string
>([
  ['enter_court', `Record the court referral with the counsel outcome ${CASE_PAGE}.`],
  ['close', `Close the case with its reason ${CASE_PAGE}.`],
  ['send_notice', `Send the notice of violation ${CASE_PAGE}.`],
  ['send_cure_notice', `Send the cure notice ${CASE_PAGE}.`],
  ['file_civil_action', `Record the civil action ${CASE_PAGE}.`],
])

function recorderCapability(transition: LifecycleTransition): Capability {
  return transition.purpose === 'enter_court' ? 'enforcement.refer_counsel' : 'enforcement.manage'
}

async function beforeMove(tx: Tx, move: PendingMove): Promise<Result<void, MoveError>> {
  const block = await caseMoveBlock(tx, move.case.id, move.transition.purpose, move.kindInput)
  return block === null ? ok(undefined) : err('condition_unmet')
}

async function writeEnding(tx: Tx, move: RecordedMove, closureReason: string | null) {
  const target = move.toState === null ? null : stateOf(move.lifecycle, move.toState)
  if (target?.terminal === true) {
    await tx
      .update(enforcementCases)
      .set({ closedOn: move.effectiveOn, closureReason, updatedAt: new Date() })
      .where(eq(enforcementCases.id, move.case.id))
    await recordSystemEvent(tx, { kind: 'case_closed', caseId: move.case.id }, move.effectiveOn)
  } else if (move.transition.purpose === 'reopen') {
    await tx
      .update(enforcementCases)
      .set({ closedOn: null, closureReason: null, updatedAt: new Date() })
      .where(eq(enforcementCases.id, move.case.id))
  }
}

async function afterMove(
  tx: Tx,
  move: RecordedMove,
  signal: AbortSignal,
): Promise<Result<void, 'fees_incomplete'>> {
  if (move.toState === null || move.toState === move.fromState) return ok(undefined)
  const input = caseMoveInput(move.kindInput)
  await writeEnding(tx, move, input.closureReason)
  await writeAudit(
    tx,
    {
      actor: toAuditActor(move.recordedBy),
      action: 'enforcement.case_status',
      entityType: 'enforcement_case',
      entityId: move.case.id,
      before: { status: move.fromState },
      after: { status: move.toState, reason: input.closureReason ?? input.note },
    },
    signal,
  )
  return ok(undefined)
}

export const ENFORCEMENT_CASE_HOOK: CaseKindHook = {
  afterMove,
  beforeMove,
  recorderCapability,
  beforeDisclose: (tx, ref) => caseDisclosureReady(tx, ref),
  clearedFields: (db, ref, audience) => clearedCaseFields(db, ref, audience),
  ownedMoveCopy: ownedByPurpose(ENFORCEMENT_CASE_OWNERS),
}
