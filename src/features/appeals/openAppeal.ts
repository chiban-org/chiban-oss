import type { Tx } from '@/db/client'
import { appeals } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import type { AnyActor } from '@/features/audit/actorRef'
import { type CaseRef, PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { latestLifecycle } from '@/features/lifecycle/choose/lifecycleFor'
import { activeHolds } from '@/features/lifecycle/holds/caseHolds'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { runMove } from '@/features/lifecycle/runner/runMove'
import type { DeciderRef, MoveError } from '@/features/lifecycle/runner/types'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import { activePack } from '@/features/packs/registry'
import type { AppealRoute, Lifecycle, LifecycleTransition } from '@/features/packs/schema'
import { NOTICE_RECEIVED_FIELD } from '@/features/packs/schema/appealRoutes'
import { shapeOf } from '@/features/packs/schema/linkKindFields'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { challengeNodeOf, followedNodeId, hasCourtPetitionOn } from './challengeNodes'
import { challengesAnIssue } from './issuingMove'
import { filedAfterMoveWindow } from './moveWindow'
import { type LockedParent, lockedParent } from './openParent'
import { startOverdueWindow } from './overdueWindow'
import { appealsThePermit, filingDateRefusal } from './permitFiling'
import { routeAdmitsParent } from './routeEligibility'

export type OpenAppealError =
  | 'route_not_allowed'
  | 'not_issued'
  | 'before_parent'
  | 'duplicate_step'
  | 'hold_refuses_appeal'
  | 'filed_during_hold'
  | 'before_reinstatement'
  | 'filed_late'
  | MoveError

export type AppealParent =
  | { nodeId: string }
  | { moveId: string }
  | { case: CaseRef; overdueClock: string }

export interface OpenAppealInput {
  routeKey: string
  parent: AppealParent
  filedOn: CivilDate
  appellantName: string
  heardAsApplicationId?: string
  linkedComponent?: boolean
  receivedOn?: CivilDate
  noticeReceivedOn?: CivilDate
}

export interface OpeningInput {
  parentNodeId: string | null
  heardAsApplicationId: string | null
  linkedComponent: boolean
}

function openRoute(key: string): AppealRoute | null {
  return activePack().appealRoutes.find((r) => r.key === key) ?? null
}

async function parentActive(tx: Tx, parent: LockedParent): Promise<boolean> {
  return (await loadCaseRow(tx, parent.case))?.stateCategory === 'active'
}

async function refusal(
  tx: Tx,
  parent: LockedParent,
  route: AppealRoute,
  filing: { filedOn: CivilDate; appealsPermit: boolean },
): Promise<OpenAppealError | null> {
  const { filedOn } = filing
  if (compareCivil(filedOn, parent.occurredOn) < 0) return 'before_parent'
  const issuance =
    'transitions' in route.from &&
    parent.case.kind === 'application' &&
    (await challengesAnIssue(tx, parent.targetTransitionId))
  if (issuance && !(await parentActive(tx, parent))) return 'not_issued'
  const late = filing.appealsPermit ? await filingDateRefusal(tx, parent, filedOn) : null
  if (late !== null) return late
  const node = parent.node
  const followed =
    route.node === 'court_petition' && node !== null ? followedNodeId(node, 'court_petition') : null
  if (followed !== null && (await hasCourtPetitionOn(tx, followed))) return 'duplicate_step'
  if (route.admittedWhileHeld === true) return null
  const refusing = (loadPack().holdKinds ?? [])
    .filter((k) => k.admitsAppeals === false)
    .map((k) => k.key)
  const holds = await activeHolds(tx, parent.case)
  return holds.some((h) => refusing.includes(h.holdKind)) ? 'hold_refuses_appeal' : null
}

function declaresReceipt(t: LifecycleTransition): boolean {
  const fields = (t.action.extraFields as { key: string }[] | undefined) ?? []
  return fields.some((f) => f.key === NOTICE_RECEIVED_FIELD)
}

function openingPayload(t: LifecycleTransition, input: OpenAppealInput): Record<string, unknown> {
  const def = STEP_TYPES[t.action.type]
  const only = def.outcomes(t.action)
  return {
    [def.dateKey]: input.filedOn,
    ...(only?.length === 1 ? { outcome: only[0] } : {}),
    ...(input.noticeReceivedOn === undefined || !declaresReceipt(t)
      ? {}
      : { [NOTICE_RECEIVED_FIELD]: input.noticeReceivedOn }),
  }
}

function deciderOf(actor: AnyActor): DeciderRef {
  return actor.kind === 'system'
    ? { kind: 'reserved', actor: 'official' }
    : { kind: 'person', userId: actor.userId }
}

async function insertAppeal(
  tx: Tx,
  actor: AnyActor,
  opening: { input: OpenAppealInput; parent: LockedParent; lifecycle: Lifecycle },
): Promise<CaseRef> {
  const { input, parent, lifecycle } = opening
  const [row] = await tx
    .insert(appeals)
    .values({
      applicationId: parent.case.kind === 'application' ? parent.case.id : null,
      filedOn: input.filedOn,
      appellantName: input.appellantName,
      recordedBy: actor.kind === 'system' ? null : actor.userId,
      lifecycleKey: lifecycle.key,
      lifecycleVersion: lifecycle.version,
      state: PRE_FILING_STATE,
      stateCategory: 'intake',
      routeKey: input.routeKey,
    })
    .returning({ id: appeals.id })
  return { kind: 'appeal', id: row?.id ?? '' }
}

async function linkHeardAs(tx: Tx, appeal: CaseRef, input: OpenAppealInput): Promise<void> {
  if (input.heardAsApplicationId === undefined) return
  const kind = (loadPack().linkKinds ?? []).find(
    (k) => shapeOf(k) === 'heard_as' && k.from === 'appeal' && k.to === 'application',
  )
  if (kind === undefined) return
  await linkCases(tx, {
    linkKind: kind.key,
    from: appeal,
    to: { kind: 'application', id: input.heardAsApplicationId },
    targetTransitionId: null,
    createdOn: input.filedOn,
  })
}

export interface OpenedAppeal {
  appealId: string
  nodeId: string | null
  appealedPermitId: string | null
}

interface Prepared {
  appealsPermit: boolean
  route: AppealRoute
  parent: LockedParent
  lifecycle: Lifecycle
  opening: LifecycleTransition
}

async function prepared(
  tx: Tx,
  input: OpenAppealInput,
  signal: AbortSignal,
): Promise<Result<Prepared, OpenAppealError>> {
  const route = openRoute(input.routeKey)
  if (route === null) return err('route_not_allowed')
  const parent = await lockedParent(tx, input.parent, route)
  const linkedComponent = input.linkedComponent === true
  if (parent === null || !(await routeAdmitsParent(tx, route, parent, { linkedComponent, signal })))
    return err('route_not_allowed')
  const appealsPermit =
    parent.case.kind === 'application' && (await appealsThePermit(tx, parent, route))
  const refused = await refusal(tx, parent, route, { filedOn: input.filedOn, appealsPermit })
  if (refused !== null) return err(refused)
  if (await filedAfterMoveWindow(tx, { parent, route, filing: input }, signal)) {
    return err('filed_late')
  }
  const lifecycle = latestLifecycle(loadPack(), route.lifecycle)
  const opening = lifecycle?.transitions.find((t) => t.key === route.openWith)
  if (lifecycle === null || opening === undefined) return err('route_not_allowed')
  return ok({ appealsPermit, route, parent, lifecycle, opening })
}

async function openIn(
  tx: Tx,
  actor: AnyActor,
  input: OpenAppealInput,
  run: { signal: AbortSignal; now: Date },
): Promise<Result<OpenedAppeal, OpenAppealError>> {
  const { signal, now } = run
  const ready = await prepared(tx, input, signal)
  if (!ready.ok) return ready
  const { appealsPermit, route, parent, lifecycle, opening } = ready.value
  const appeal = await insertAppeal(tx, actor, { input, parent, lifecycle })
  const opened = await openCase(
    tx,
    actor,
    { case: appeal, onDate: input.receivedOn ?? input.filedOn, expectedRowVersion: 0 },
    signal,
    now,
  )
  if (!opened.ok) {
    return err(opened.error === 'stale_version' ? 'stale_version' : 'invalid_transition')
  }
  await linkCases(tx, {
    linkKind: route.linkKind,
    from: appeal,
    to: parent.case,
    targetTransitionId: parent.targetTransitionId,
    createdOn: input.filedOn,
  })
  await linkHeardAs(tx, appeal, input)
  await startOverdueWindow(tx, { parent, route, filedOn: input.filedOn }, run)
  const kindInput: { opening: OpeningInput } = {
    opening: {
      parentNodeId: parent.node?.id ?? null,
      heardAsApplicationId: input.heardAsApplicationId ?? null,
      linkedComponent: input.linkedComponent === true,
    },
  }
  const moved = await runMove(
    tx,
    {
      case: appeal,
      transitionKey: opening.key,
      expectedRowVersion: opened.value.rowVersion,
      payload: openingPayload(opening, input),
      effectiveOn: input.filedOn,
      decidedBy: deciderOf(actor),
      recordedBy: actor,
      kindInput,
    },
    signal,
    now,
  )
  if (!moved.ok) return err(moved.error)
  const node = await challengeNodeOf(tx, appeal.id)
  return ok({
    appealId: appeal.id,
    nodeId: node?.id ?? null,
    appealedPermitId: appealsPermit ? parent.case.id : null,
  })
}

export async function openAppeal(
  tx: Tx,
  actor: AnyActor,
  input: OpenAppealInput,
  signal: AbortSignal,
  now: Date,
): Promise<Result<OpenedAppeal, OpenAppealError>> {
  signal.throwIfAborted()
  await lockClosuresShared(tx)
  return await transactionResult(tx, (sp) => openIn(sp, actor, input, { signal, now }))
}
