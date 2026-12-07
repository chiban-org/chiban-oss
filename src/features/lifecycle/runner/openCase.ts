import type { Tx } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import type { AnyActor } from '@/features/audit/actorRef'
import { pinScopedSettings } from '@/features/clocks/typeScopedSetting'
import { assessFees } from '@/features/fees/assess'
import { type CaseRef, PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { auditFiling } from '@/features/lifecycle/kinds/applicationOutcome'
import { pinnedLifecycle, stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { lockCaseRow, writeCaseState } from '@/features/lifecycle/store/caseRow'
import { appendCaseEvents } from '@/features/lifecycle/store/events'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { runClockStep } from './clockStep'
import { withAliases } from './reservedEvents'

export type OpenCaseError = 'invalid_transition' | 'stale_version' | 'fees_incomplete'

export async function openCase(
  tx: Tx,
  actor: AnyActor,
  input: { case: CaseRef; onDate: CivilDate; expectedRowVersion: number; cutover?: boolean },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ state: string; rowVersion: number }, OpenCaseError>> {
  const row = await lockCaseRow(tx, input.case)
  if (
    row === null ||
    row.lifecycleKey === null ||
    row.lifecycleVersion === null ||
    row.state !== PRE_FILING_STATE
  ) {
    return err('invalid_transition')
  }
  if (row.rowVersion !== input.expectedRowVersion) return err('stale_version')
  const app = await loadApplicationContext(tx, input.case.id, signal)
  if (app === null) return err('invalid_transition')
  if (app.typeBody.payTiming === 'at_intake') {
    const assessed = await assessFees(tx, app.id, 'at_intake', actor, signal)
    if (!assessed.ok) return err('fees_incomplete')
  }
  await pinScopedSettings(tx, app, loadPack(), signal)
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const rowVersion = row.rowVersion + 1
  await writeCaseState(tx, input.case, {
    state: lifecycle.initial,
    stateCategory: stateOf(lifecycle, lifecycle.initial).category,
    rowVersion,
  })
  await auditFiling(
    tx,
    actor,
    {
      applicationId: app.id,
      substep: app.substep,
      state: lifecycle.initial,
      cutover: input.cutover === true,
    },
    signal,
  )
  const emitted = await appendCaseEvents(
    tx,
    input.case,
    withAliases(input.case, lifecycle, ['received']).map((key) => ({
      key,
      effectiveOn: input.onDate,
      source: 'reserved' as const,
      sourceId: null,
    })),
    now,
  )
  await runClockStep(
    tx,
    {
      ref: input.case,
      lifecycle,
      emitted,
      entered: stateOf(lifecycle, lifecycle.initial).category,
      decisionFacts: {},
      now,
    },
    signal,
  )
  return ok({ state: lifecycle.initial, rowVersion })
}
