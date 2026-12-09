import type { Tx } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import type { AnyActor } from '@/features/audit/actorRef'
import { refreshDisclosure } from '@/features/disclosure/refresh'
import { type CaseRef, PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { auditFiling } from '@/features/lifecycle/kinds/applicationOutcome'
import { CASE_KIND_HOOKS } from '@/features/lifecycle/kinds/registry'
import { linkToTownCases } from '@/features/lifecycle/links/townMembership'
import { pinnedLifecycle, stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { lockCaseRow, writeCaseState } from '@/features/lifecycle/store/caseRow'
import { appendCaseEvents } from '@/features/lifecycle/store/events'
import { notifyCaseOpened } from '@/features/lifecycle/vocabulary'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import { pinSlotsAtFiling } from '@/features/slots/pinSlots'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { afterCaseEvents } from './afterEvents'
import { runClockStep } from './clockStep'
import { withAliases } from './reservedEvents'

export type OpenCaseError =
  | 'invalid_transition'
  | 'stale_version'
  | 'fees_incomplete'
  | 'not_allowed_in_area'

interface OpenInput {
  case: CaseRef
  onDate: CivilDate
  expectedRowVersion: number
  cutover?: boolean
  startAt?: Date
}

async function auditApplicationFiling(
  tx: Tx,
  filing: { actor: AnyActor; input: OpenInput; state: string },
  signal: AbortSignal,
): Promise<void> {
  const { actor, input, state } = filing
  if (input.case.kind !== 'application') return
  const app = await loadApplicationContext(tx, input.case.id, signal)
  if (app === null) return
  await auditFiling(
    tx,
    actor,
    { applicationId: app.id, substep: app.substep, state, cutover: input.cutover === true },
    signal,
  )
}

export async function openCase(
  tx: Tx,
  actor: AnyActor,
  input: OpenInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ state: string; rowVersion: number }, OpenCaseError>> {
  await lockClosuresShared(tx)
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
  const hook = CASE_KIND_HOOKS[input.case.kind]
  if (hook === undefined) return err('invalid_transition')
  const opened = await hook.open?.(tx, input.case, { onDate: input.onDate, actor }, signal)
  if (opened !== undefined && !opened.ok) return opened
  await pinSlotsAtFiling(tx, input.case, input.onDate, signal)
  if (input.case.kind !== 'application') {
    await linkToTownCases(tx, input.case, input.onDate, signal)
  }
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const initial = stateOf(lifecycle, lifecycle.initial).category
  const rowVersion = row.rowVersion + 1
  await writeCaseState(tx, input.case, {
    state: lifecycle.initial,
    stateCategory: initial,
    rowVersion,
  })
  await auditApplicationFiling(tx, { actor, input, state: lifecycle.initial }, signal)
  const emitted = await appendCaseEvents(
    tx,
    input.case,
    withAliases(input.case, lifecycle, ['received']).map((key) => ({
      key,
      effectiveOn: input.onDate,
      source: 'reserved' as const,
      sourceId: null,
      ...(input.startAt === undefined
        ? {}
        : { payload: { start_at: input.startAt.toISOString() } }),
    })),
    now,
  )
  await runClockStep(
    tx,
    { ref: input.case, lifecycle, emitted, entered: initial, decisionFacts: {}, now },
    signal,
  )
  await afterCaseEvents(tx, input.case, emitted, initial, signal, now)
  await notifyCaseOpened(tx, input.case, signal)
  await refreshDisclosure(tx, input.case, now, signal)
  return ok({ state: lifecycle.initial, rowVersion })
}
