import type { Tx } from '@/db/client'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import { setSubstep } from '@/features/applications/substep'
import type { Actor } from '@/features/auth/actor'
import { requireDue } from '@/features/clocks/clockDue'
import { moveApplication } from '@/features/lifecycle/kinds/applicationMoves'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { requestMoveFrom } from '@/features/lifecycle/readers/byLawClocks'
import { sweepCase } from '@/features/lifecycle/runner/sweep'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { loadPack } from '@/features/packs/loadPack'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import type { CertificationError } from './certification'

export const CERTIFIED_SUBSTEP = 'certified_by_selectmen'
const REQUESTER = { requested_by: 'legislative_body', requester_name: 'Governing body' } as const

export interface PinnedCertificationInput {
  requestedOn: CivilDate
  outcome: 'pending' | 'certified' | 'refused'
  decidedOn: CivilDate
}

async function requestClockIsOverdue(
  tx: Tx,
  app: ApplicationContext,
  clockKey: string,
  requestedOn: CivilDate,
): Promise<boolean> {
  const open = await clocksForCase(tx, { kind: 'application', id: app.id })
  return open.some(
    (c) =>
      c.ruleKey === clockKey &&
      (c.status === 'running' || c.status === 'overdue') &&
      compareCivil(requireDue(c), requestedOn) === -1,
  )
}

function refusal(error: unknown): CertificationError {
  return error === 'forbidden' || error === 'not_found' ? error : 'invalid_state'
}

export async function recordPinnedCertification(
  tx: Tx,
  actor: Actor,
  app: ApplicationContext,
  input: PinnedCertificationInput,
  run: { signal: AbortSignal; now: Date },
): Promise<Result<void, CertificationError>> {
  if (app.lifecycleKey === null || app.lifecycleVersion === null) return err('invalid_state')
  const lifecycle = pinnedLifecycle(loadPack(), app.lifecycleKey, app.lifecycleVersion)
  const request = requestMoveFrom(lifecycle, app.state)
  const clockKey = request?.action.clock
  if (request === undefined || typeof clockKey !== 'string') {
    return err(app.stateCategory === 'open' ? 'clock_not_overdue' : 'not_under_review')
  }
  if (!(await requestClockIsOverdue(tx, app, clockKey, input.requestedOn))) {
    return err('clock_not_overdue')
  }
  const certified = input.outcome === 'certified'
  const requested = await moveApplication(
    tx,
    actor,
    {
      applicationId: app.id,
      purpose: 'request_certification',
      expectedRowVersion: app.rowVersion,
      effectiveOn: input.requestedOn,
      payload: {
        requested_on: input.requestedOn,
        ...REQUESTER,
        status: input.outcome,
        ...(certified ? { decided_on: input.decidedOn } : {}),
      },
    },
    run.signal,
    run.now,
  )
  if (!requested.ok) return err(refusal(requested.error))
  if (!certified) return ok(undefined)
  const swept = await sweepCase(
    tx,
    { kind: 'application', id: app.id },
    input.decidedOn,
    run.signal,
    run.now,
  )
  if (swept.fired.length === 0 || swept.failures.length > 0) return err('invalid_state')
  const after = await loadApplicationContext(tx, app.id, run.signal)
  if (after === null) return err('not_found')
  const stepped = await setSubstep(
    tx,
    actor,
    { applicationId: app.id, substep: CERTIFIED_SUBSTEP, expectedRowVersion: after.rowVersion },
    run.signal,
  )
  return stepped.ok ? ok(undefined) : err('invalid_state')
}
