import type { Tx } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import type { CoreState } from '@/features/applications/states'
import { setSubstep } from '@/features/applications/transition'
import type { Actor } from '@/features/auth/actor'
import type { GateResult } from '@/features/gates/evaluateGates'
import { transitionErrorOf } from '@/features/lifecycle/kinds/applicationErrors'
import { moveApplication } from '@/features/lifecycle/kinds/applicationMoves'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

const CERTIFICATE_PENDING_SUBSTEP = 'co_pending'

export type CloseOnFinalError = 'forbidden' | { gateBlocked: GateResult[] }

export async function applyPassedFinal(
  tx: Tx,
  actor: Actor,
  applicationId: string,
  today: CivilDate,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ applicationState: CoreState; closed: boolean }, CloseOnFinalError>> {
  const app = await loadApplicationContext(tx, applicationId, signal)
  if (app === null) return err('forbidden')
  if (app.typeBody.workflow.closesOn === 'certificate_of_occupancy') {
    const moved = await setSubstep(
      tx,
      actor,
      {
        applicationId,
        substep: CERTIFICATE_PENDING_SUBSTEP,
        expectedRowVersion: app.rowVersion,
      },
      signal,
    )
    if (!moved.ok && moved.error === 'forbidden') return err('forbidden')
    return ok({ applicationState: app.state, closed: false })
  }
  const closed = await moveApplication(
    tx,
    actor,
    {
      applicationId,
      purpose: 'close',
      coreTarget: 'closed',
      closureReason: 'final_inspection_passed',
      expectedRowVersion: app.rowVersion,
      effectiveOn: today,
    },
    signal,
    now,
  )
  if (closed.ok) return ok({ applicationState: 'closed', closed: true })
  const error = transitionErrorOf(closed.error)
  if (typeof error === 'object') return err(error)
  return err('forbidden')
}
