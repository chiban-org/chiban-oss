import type { Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle, transitionOf } from '@/features/lifecycle/pinnedLifecycle'
import { runMove } from '@/features/lifecycle/runner/runMove'
import type { DeciderRef, MoveError, MoveRecord } from '@/features/lifecycle/runner/types'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'
import { err, type Result } from '@/types/result'
import { type CaseLinkRow, linkKindOf } from './caseLinks'

export interface ParentInvocation {
  child: CaseRef
  childTransitionId: string
  link: CaseLinkRow
  transitionKey: string
  decidedBy: DeciderRef
  effectiveOn: CivilDate
  payload: Record<string, unknown>
}

function payloadFor(
  stepType: string,
  input: ParentInvocation,
  note: string,
): Record<string, unknown> | null {
  if (stepType === 'staff_action') return { acted_on: input.effectiveOn, note }
  if (stepType === 'court_ruling') return input.payload
  return null
}

export async function invokeOnParent(
  tx: Tx,
  input: ParentInvocation,
  signal: AbortSignal,
  now: Date,
): Promise<Result<MoveRecord, MoveError>> {
  const parent: CaseRef = { kind: input.link.toKind, id: input.link.toId }
  const row = await lockCaseRow(tx, parent)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) {
    return err('invalid_transition')
  }
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const transition = transitionOf(lifecycle, input.transitionKey)
  if (transition === null) return err('invalid_transition')
  const label = linkKindOf(input.link.linkKind)?.label ?? input.link.linkKind
  const payload = payloadFor(transition.action.type, input, `Recorded through ${label}`)
  if (payload === null) return err('payload_invalid')
  return await runMove(
    tx,
    {
      case: parent,
      transitionKey: input.transitionKey,
      expectedRowVersion: row.rowVersion,
      payload,
      effectiveOn: input.effectiveOn,
      decidedBy: input.decidedBy,
      recordedBy: { kind: 'system', job: 'child-effect' },
      via: {
        kind: 'child_effect',
        child: input.child,
        childTransitionId: input.childTransitionId,
        linkId: input.link.id,
      },
    },
    signal,
    now,
  )
}
