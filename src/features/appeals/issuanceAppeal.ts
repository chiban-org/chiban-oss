import type { DbOrTx, Tx } from '@/db/client'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { holdActedOnOrAfter } from '@/features/enforcement/holdReads'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { activeHolds } from '@/features/lifecycle/holds/caseHolds'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { runMove } from '@/features/lifecycle/runner/runMove'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { loadPack } from '@/features/packs/loadPack'
import type { LifecycleTransition } from '@/features/packs/schema'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { type OpenAppealError, openAppeal } from './openAppeal'
import { issuanceRoutes, openPermitAppeals, permitResolutionsOf } from './permitAppeals'

export type FilingError = 'not_issued' | 'before_reinstatement' | 'filed_during_hold'

export type ResolveError =
  | 'forbidden'
  | 'no_open_appeal'
  | 'before_filing'
  | 'not_suspended'
  | 'future_date'
  | 'before_hold'

export interface AppealInput {
  applicationId: string
  filedOn: CivilDate
  appellantName: string
}

export interface ResolveInput {
  applicationId: string
  resolvedOn: CivilDate
  outcome: 'permit_upheld' | 'permit_revoked'
}

const permitRef = (id: string): CaseRef => ({ kind: 'application', id })

export async function acceptsAppealOnCases(
  db: DbOrTx,
  app: Pick<ApplicationContext, 'id' | 'stateCategory'>,
): Promise<boolean> {
  if (app.stateCategory !== 'active') return false
  const refusing = new Set(
    (loadPack().holdKinds ?? []).filter((k) => k.admitsAppeals === false).map((k) => k.key),
  )
  return !(await activeHolds(db, permitRef(app.id))).some((h) => refusing.has(h.holdKind))
}

async function liveIssueMove(tx: Tx, app: ApplicationContext) {
  if (app.lifecycleKey === null || app.lifecycleVersion === null) return undefined
  const lifecycle = pinnedLifecycle(loadPack(), app.lifecycleKey, app.lifecycleVersion)
  const issuing = new Set(
    lifecycle.transitions.filter((t) => t.purpose === 'issue').map((t) => t.key),
  )
  return (await caseTransitionsFor(tx, permitRef(app.id)))
    .filter((m) => m.supersededAt === null && issuing.has(m.transitionKey))
    .at(-1)
}

function filingErrorOf(error: OpenAppealError): FilingError {
  if (error === 'filed_during_hold' || error === 'before_reinstatement') return error
  return error === 'before_parent' ? 'before_reinstatement' : 'not_issued'
}

export async function writeAppealRecordAudit(
  tx: Tx,
  actor: Actor,
  input: AppealInput,
  signal: AbortSignal,
): Promise<void> {
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'appeal.record',
      entityType: 'application',
      entityId: input.applicationId,
      after: { filedOn: input.filedOn, appellantName: input.appellantName },
    },
    signal,
  )
}

export async function recordOnAppealCase(
  tx: Tx,
  actor: Actor,
  input: AppealInput,
  run: { signal: AbortSignal; now: Date },
): Promise<Result<void, FilingError>> {
  if ((await lockCaseRow(tx, permitRef(input.applicationId))) === null) return err('not_issued')
  const app = await loadApplicationContext(tx, input.applicationId, run.signal)
  if (app === null || !(await acceptsAppealOnCases(tx, app))) return err('not_issued')
  const issue = await liveIssueMove(tx, app)
  const route =
    issue === undefined
      ? undefined
      : issuanceRoutes().find((r) => r.from.transitions.includes(issue.transitionKey))
  if (issue === undefined || route === undefined) return err('not_issued')
  const opened = await openAppeal(
    tx,
    actor,
    {
      routeKey: route.key,
      parent: { moveId: issue.id },
      filedOn: input.filedOn,
      appellantName: input.appellantName,
    },
    run.signal,
    run.now,
  )
  if (!opened.ok) return err(filingErrorOf(opened.error))
  await writeAppealRecordAudit(tx, actor, input, run.signal)
  return ok(undefined)
}

function fromStates(t: LifecycleTransition): string[] {
  return Array.isArray(t.from) ? [...t.from] : [t.from]
}

function resolutionPayload(t: LifecycleTransition, on: CivilDate): Record<string, unknown> {
  return { [STEP_TYPES[t.action.type].dateKey]: on }
}

export async function resolveOnAppealCase(
  tx: Tx,
  actor: Actor,
  input: ResolveInput,
  run: { signal: AbortSignal; now: Date },
): Promise<Result<void, ResolveError>> {
  if ((await lockCaseRow(tx, permitRef(input.applicationId))) === null) {
    return err('no_open_appeal')
  }
  const [open] = await openPermitAppeals(tx, input.applicationId)
  if (open === undefined) return err('no_open_appeal')
  if (compareCivil(input.resolvedOn, open.filedOn as CivilDate) < 0) return err('before_filing')
  if (await holdActedOnOrAfter(tx, input.applicationId, input.resolvedOn, run.signal)) {
    return err('before_hold')
  }
  const ref: CaseRef = { kind: 'appeal', id: open.id }
  const row = await lockCaseRow(tx, ref)
  if (row?.lifecycleKey == null || row.lifecycleVersion === null) return err('no_open_appeal')
  const purpose = input.outcome === 'permit_upheld' ? 'uphold' : 'overturn'
  const move = permitResolutionsOf(
    pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion),
  ).find((t) => t.purpose === purpose && fromStates(t).includes(row.state))
  if (move === undefined) return err('not_suspended')
  const moved = await runMove(
    tx,
    {
      case: ref,
      transitionKey: move.key,
      expectedRowVersion: row.rowVersion,
      payload: resolutionPayload(move, input.resolvedOn),
      effectiveOn: input.resolvedOn,
      decidedBy: { kind: 'person', userId: actor.userId },
      recordedBy: actor,
    },
    run.signal,
    run.now,
  )
  if (!moved.ok) return err('not_suspended')
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'appeal.resolve',
      entityType: 'application',
      entityId: input.applicationId,
      after: { outcome: input.outcome, resolvedOn: input.resolvedOn },
    },
    run.signal,
  )
  return ok(undefined)
}
