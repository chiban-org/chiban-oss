import type { Tx } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import type { AnyActor } from '@/features/audit/actorRef'
import { evaluateGates, type GateResult } from '@/features/gates/evaluateGates'
import { openCase } from '@/features/lifecycle/runner/openCase'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type FileError = 'invalid_transition' | 'not_allowed_in_area' | { gateBlocked: GateResult[] }

export async function fileRunnerCase(
  tx: Tx,
  actor: AnyActor,
  input: { applicationId: string; today: CivilDate; cutover: boolean; expectedRowVersion: number },
  run: { signal: AbortSignal; now: Date },
): Promise<Result<{ state: string }, FileError>> {
  const { signal, now } = run
  if (!input.cutover) {
    const app = await loadApplicationContext(tx, input.applicationId, signal)
    if (app === null) return err('invalid_transition')
    const gates = await evaluateGates(tx, app, 'intake', input.today, signal)
    if (gates.some((g) => g.effective === 'blocked')) return err({ gateBlocked: gates })
  }
  const opened = await openCase(
    tx,
    actor,
    {
      case: { kind: 'application', id: input.applicationId },
      onDate: input.today,
      expectedRowVersion: input.expectedRowVersion,
      cutover: input.cutover,
    },
    signal,
    now,
  )
  if (opened.ok) return ok({ state: opened.value.state })
  return err(opened.error === 'not_allowed_in_area' ? opened.error : 'invalid_transition')
}
