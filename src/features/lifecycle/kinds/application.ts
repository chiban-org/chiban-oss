import { and, eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { applications, clockAdjustments, clockPauses, clocks } from '@/db/schema'
import { CLOSURES_REVOKING_APPROVAL } from '@/features/applications/closureReasons'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import { toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import { isPastDue } from '@/features/clocks/clockDue'
import { supersedeHearingDependentClocks } from '@/features/clocks/triggeredClocks'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok } from '@/types/result'
import { applicationBeforeMove, staffMayList } from './applicationChecks'
import {
  assessAtDecision,
  assessDirectIssue,
  closureReasonFor,
  issuedOnFor,
  notifiesIssue,
  queueIssueNotice,
} from './applicationEffects'
import { openApplication } from './applicationOpen'
import { auditDeemedRefusal, auditMove, recordOutcome, reopenOutcome } from './applicationOutcome'
import { applicationMoveInput } from './applicationPayloads'
import type { CaseKindHook, RecordedMove } from './registry'

async function restartStoppedClocks(tx: Tx, applicationId: string, today: CivilDate) {
  const stopped = await tx
    .select({ id: clocks.id, currentDue: clocks.currentDue })
    .from(clocks)
    .where(and(eq(clocks.caseId, applicationId), eq(clocks.status, 'stopped')))
  for (const clock of stopped) {
    const waived = await tx
      .select({ id: clockAdjustments.id })
      .from(clockAdjustments)
      .where(and(eq(clockAdjustments.clockId, clock.id), eq(clockAdjustments.kind, 'waiver')))
    const pauses = await tx.select().from(clockPauses).where(eq(clockPauses.clockId, clock.id))
    if (waived.length > 0 || pauses.some((p) => p.resumedOn === null)) continue
    await tx
      .update(clocks)
      .set({ status: isPastDue(clock.currentDue, today) ? 'overdue' : 'running' })
      .where(eq(clocks.id, clock.id))
  }
}

function substepOnEntry(
  declared: { state: string; key: string; onEntry?: true }[],
  state: string,
): string | null {
  return declared.find((s) => s.state === state && s.onEntry === true)?.key ?? null
}

async function deferFees(tx: Tx, move: RecordedMove, app: ApplicationContext, signal: AbortSignal) {
  const assessed = await assessAtDecision(tx, move.recordedBy, app, signal, move.effectiveOn)
  if (assessed.ok) return ok(undefined)
  if (!move.byLaw) return err('fees_incomplete' as const)
  await writeAudit(
    tx,
    {
      actor: toAuditActor(move.recordedBy),
      action: 'fees.assessment_deferred',
      entityType: 'application',
      entityId: move.case.id,
      after: { stage: 'at_approval' },
    },
    signal,
  )
  return ok(undefined)
}

async function assessOnEntry(
  tx: Tx,
  move: RecordedMove,
  app: ApplicationContext,
  signal: AbortSignal,
) {
  if (move.toState === null) return ok(undefined)
  if (move.toCategory === 'decided' && move.fromCategory !== 'decided') {
    return await deferFees(tx, move, app, signal)
  }
  if (move.toCategory === 'active' && move.fromCategory === 'intake') {
    return await assessDirectIssue(tx, move, app, signal)
  }
  return ok(undefined)
}

function rowPatch(move: RecordedMove, app: ApplicationContext) {
  const patch: Partial<typeof applications.$inferInsert> = {}
  if (move.toState === null) return patch
  const category = move.toCategory
  patch.substep = substepOnEntry(app.typeBody.workflow.substeps, move.toState)
  if (category === 'decided' || category === 'closed_denied') {
    patch.decidedOn =
      move.byLaw && move.transition.operationOfLaw?.trigger !== 'on_request_after_elapse'
        ? (move.firedOn ?? move.effectiveOn)
        : move.effectiveOn
  }
  patch.closureReason = closureReasonFor(move, app)
  if (category === 'active') patch.issuedOn = issuedOnFor(move, app)
  if (move.transition.reopens === true && category === 'open') patch.decidedOn = null
  return patch
}

export const APPLICATION_HOOK: CaseKindHook = {
  open: openApplication,
  decidesStaffPermission: (t) => t.purpose !== undefined || t.action.type === 'completeness',
  staffMayList,
  closureKeepsFollowUps: (kindInput) =>
    !CLOSURES_REVOKING_APPROVAL.includes(applicationMoveInput(kindInput).closureReason ?? ''),
  beforeMove: applicationBeforeMove,
  async afterMove(tx, move: RecordedMove, signal) {
    const app = await loadApplicationContext(tx, move.case.id, signal)
    if (app === null) return ok(undefined)
    const changed = move.toState !== null
    const category = move.toCategory
    const fees = await assessOnEntry(tx, move, app, signal)
    if (!fees.ok) return fees
    if (changed && (category === 'decided' || category === 'closed_denied')) {
      await supersedeHearingDependentClocks(tx, move.case.id, signal)
    }
    const reopened = move.transition.reopens === true && changed
    if (reopened && move.fromCategory === 'closed_denied') await reopenOutcome(tx, move, signal)
    const patch = rowPatch(move, app)
    if (Object.keys(patch).length > 0) {
      await tx.update(applications).set(patch).where(eq(applications.id, move.case.id))
    }
    if (changed) await recordOutcome(tx, move, signal)
    if (notifiesIssue(move)) await queueIssueNotice(tx, move, signal)
    if (reopened) {
      await restartStoppedClocks(tx, move.case.id, await townToday(tx, move.recordedAt, signal))
    }
    if (changed) {
      await auditMove(tx, move, category, signal)
      await auditDeemedRefusal(tx, move, signal)
    }
    return ok(undefined)
  },
}
