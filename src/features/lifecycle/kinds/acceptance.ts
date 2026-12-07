import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { applications } from '@/db/schema'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { mayCompleteApplication } from '@/features/building/markCompleteAccess'
import type { GateResult } from '@/features/gates/evaluateGates'
import { evaluateGates } from '@/features/gates/evaluateGates'
import { emitCaseEvent } from '@/features/lifecycle/events/caseEvents'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { runMove } from '@/features/lifecycle/runner/runMove'
import type { MoveError } from '@/features/lifecycle/runner/types'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { type CaseRow, lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { townToday } from '@/features/town/today'
import { lockVestingPartners } from '@/features/vesting/partnerLocks'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

const COMPLETENESS_EVENT = 'application_completed'

export type AcceptanceError =
  | 'forbidden'
  | 'not_found'
  | 'invalid_state'
  | 'future_date'
  | 'before_receipt'
  | { gateBlocked: GateResult[] }
  | MoveError

function findsCompleteInPlace(lifecycle: Lifecycle, category: StateCategory): boolean {
  return category === 'open' && lifecycle.transitions.some((t) => t.action.type === 'completeness')
}

interface Finding {
  app: ApplicationContext
  row: CaseRow
  transition: LifecycleTransition
  completedOn: CivilDate
}

async function moveToComplete(
  tx: Tx,
  actor: Actor,
  { app, row, transition, completedOn }: Finding,
  run: { signal: AbortSignal; now: Date },
): Promise<Result<void, AcceptanceError>> {
  const gates =
    transition.to === undefined ? [] : await evaluateGates(tx, app, 'open', completedOn, run.signal)
  if (gates.some((g) => g.effective === 'blocked')) return err({ gateBlocked: gates })
  const moved = await runMove(
    tx,
    {
      case: row.ref,
      transitionKey: transition.key,
      expectedRowVersion: row.rowVersion,
      payload: { completed_on: completedOn },
      effectiveOn: completedOn,
      decidedBy: { kind: 'person', userId: actor.userId },
      recordedBy: actor,
    },
    run.signal,
    run.now,
  )
  return moved.ok ? ok(undefined) : err(moved.error)
}

export async function acceptApplication(
  tx: Tx,
  actor: Actor,
  input: { applicationId: string; completedOn: CivilDate; expectedRowVersion?: number },
  signal: AbortSignal,
  now: Date,
): Promise<Result<void, AcceptanceError>> {
  const ref = { kind: 'application', id: input.applicationId } as const
  await lockClosuresShared(tx)
  await lockVestingPartners(tx, ref)
  const row = await lockCaseRow(tx, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) {
    return err('not_found')
  }
  if (input.expectedRowVersion !== undefined && input.expectedRowVersion !== row.rowVersion) {
    return err('stale_version')
  }
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const transition = lifecycle.transitions.find(
    (t) => t.action.type === 'completeness' && [t.from].flat().includes(row.state),
  )
  if (transition === undefined && !findsCompleteInPlace(lifecycle, row.stateCategory)) {
    return err('invalid_state')
  }
  const app = await loadApplicationContext(tx, input.applicationId, signal)
  const capability = STEP_TYPES.completeness.capability
  const permitted =
    (await hasCapability(tx, actor.userId, capability, signal)) ||
    (await mayCompleteApplication(tx, actor, app, signal))
  if (!permitted) return err('forbidden')
  if (input.completedOn > (await townToday(tx, now, signal))) return err('future_date')
  if (app === null) return err('not_found')
  if (app.receivedDate !== null && input.completedOn < app.receivedDate) {
    return err('before_receipt')
  }
  const found =
    transition === undefined
      ? app.completedDate === null
        ? ok(undefined)
        : err('invalid_state' as const)
      : await moveToComplete(
          tx,
          actor,
          { app, row, transition, completedOn: input.completedOn },
          {
            signal,
            now,
          },
        )
  if (!found.ok) return found
  await tx
    .update(applications)
    .set({ completedDate: input.completedOn, updatedAt: new Date() })
    .where(eq(applications.id, input.applicationId))
  if (!(transition?.emits ?? []).includes(COMPLETENESS_EVENT)) {
    await emitCaseEvent(tx, ref, COMPLETENESS_EVENT, input.completedOn, signal, { now })
  }
  return ok(undefined)
}
