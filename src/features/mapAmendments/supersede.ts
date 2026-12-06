import { and, eq, inArray, isNull, ne } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import {
  appealNodes,
  applications,
  clockAdjustments,
  clocks,
  operationOfLawOutcomes,
  recordEvents,
} from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { liveFiredOutcome } from '@/features/applications/firedOutcomes'
import { CORE_STATE_CATEGORY } from '@/features/applications/states'
import { assessForTransition } from '@/features/applications/transitionEffects'
import { writeAudit, writeAuditEntry } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { stopRunningClocks } from '@/features/clocks/startClocks'
import { loadPack } from '@/features/packs/loadPack'
import { applyOutcomeSeries } from '@/features/records/assignments'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { reopenOutcomeSeries } from './reopenOutcomeSeries'
import { reverseApprovalFees } from './reverseApprovalFees'

export interface SupersedeInput {
  applicationId: string
  to: 'decided' | 'denied' | 'under_review'
  on: CivilDate | null
  metOn: CivilDate
  reference: { kind: 'legislative_action' | 'legislative_review_request'; id: string }
}

export type SupersedeError =
  | 'no_fired_outcome'
  | 'appeal_filed'
  | 'application_closed'
  | 'approval_fees_paid'

export const STATES_A_FIRED_OUTCOME_LEAVES: readonly string[] = ['decided', 'denied']

const FIRED_NODE_KINDS = ['legislative_decision', 'planning_decision'] as const

function finalActionRuleKeys(): string[] {
  return loadPack()
    .rules.filter((r) => r.kind === 'clock' && r.startEvent === 'final_action_taken')
    .map((r) => r.key)
}

async function firedNode(tx: Tx, applicationId: string, occurredOn: string | null) {
  if (occurredOn === null) return null
  const [node] = await tx
    .select()
    .from(appealNodes)
    .where(
      and(
        eq(appealNodes.applicationId, applicationId),
        inArray(appealNodes.kind, [...FIRED_NODE_KINDS]),
        isNull(appealNodes.createdBy),
        eq(appealNodes.occurredOn, occurredOn),
      ),
    )
  return node ?? null
}

async function hasChild(tx: Tx, nodeId: string): Promise<boolean> {
  const rows = await tx
    .select({ id: appealNodes.id })
    .from(appealNodes)
    .where(eq(appealNodes.parentId, nodeId))
  return rows.length > 0
}

async function retireFinalActionClocks(tx: Tx, applicationId: string): Promise<void> {
  const keys = finalActionRuleKeys()
  if (keys.length === 0) return
  await tx
    .update(clocks)
    .set({ status: 'superseded', supersededReason: 'outcome_superseded' })
    .where(
      and(
        eq(clocks.applicationId, applicationId),
        inArray(clocks.ruleKey, keys),
        ne(clocks.status, 'superseded'),
      ),
    )
}

async function dropAppealPeriodExpiry(tx: Tx, applicationId: string): Promise<void> {
  await tx
    .delete(recordEvents)
    .where(
      and(
        eq(recordEvents.applicationId, applicationId),
        eq(recordEvents.kind, 'appeal_period_expired'),
        eq(recordEvents.recordedByKind, 'system'),
      ),
    )
}

async function restartStoppedClocks(tx: Tx, applicationId: string, today: CivilDate) {
  const stopped = await tx
    .select({ id: clocks.id, currentDue: clocks.currentDue })
    .from(clocks)
    .where(and(eq(clocks.applicationId, applicationId), eq(clocks.status, 'stopped')))
  const waived = new Set(
    (
      await tx
        .select({ clockId: clockAdjustments.clockId })
        .from(clockAdjustments)
        .where(eq(clockAdjustments.kind, 'waiver'))
    ).map((r) => r.clockId),
  )
  for (const clock of stopped.filter((c) => !waived.has(c.id))) {
    await tx
      .update(clocks)
      .set({ status: clock.currentDue < today ? 'overdue' : 'running' })
      .where(eq(clocks.id, clock.id))
  }
}

async function enterOutcome(
  tx: Tx,
  actor: Actor,
  input: SupersedeInput,
  signal: AbortSignal,
): Promise<boolean> {
  if (input.to === 'denied' && input.on !== null) {
    await applyOutcomeSeries(tx, input.applicationId, 'denied', input.on, signal)
    await stopRunningClocks(tx, input.applicationId, signal)
    return false
  }
  if (input.to !== 'decided') return false
  const app = await loadApplicationContext(tx, input.applicationId, signal)
  if (app === null) return false
  const assessed = await assessForTransition(tx, actor, app, 'decided', signal)
  if (assessed.ok) return false
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'fees.assessment_deferred',
      entityType: 'application',
      entityId: input.applicationId,
      after: { stage: 'at_approval' },
    },
    signal,
  )
  return true
}

export async function supersedeFiredOutcome(
  tx: Tx,
  actor: Actor,
  input: SupersedeInput,
  signal: AbortSignal,
): Promise<Result<{ feesDeferred: boolean; rowVersion: number }, SupersedeError>> {
  const fired = await liveFiredOutcome(tx, input.applicationId)
  if (fired === null) return err('no_fired_outcome')
  const node = await firedNode(tx, input.applicationId, fired.legalEffectiveOn)
  if (node !== null && (await hasChild(tx, node.id))) return err('appeal_filed')
  const [app] = await tx.select().from(applications).where(eq(applications.id, input.applicationId))
  if (app === undefined) return err('no_fired_outcome')
  if (!STATES_A_FIRED_OUTCOME_LEAVES.includes(app.state)) return err('application_closed')
  if (app.state === 'decided' && input.to !== 'decided') {
    const reversed = await reverseApprovalFees(tx, actor, input.applicationId, signal)
    if (!reversed.ok) return reversed
  }
  const auditId = await writeAuditEntry(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'application.outcome_superseded',
      entityType: 'application',
      entityId: input.applicationId,
      before: {
        state: app.state,
        result: fired.result,
        firedOn: fired.firedOn,
        legalEffectiveOn: fired.legalEffectiveOn,
        node: node?.id ?? null,
      },
      after: { to: input.to, reference: input.reference },
    },
    signal,
  )
  await tx
    .update(operationOfLawOutcomes)
    .set({ supersededAt: new Date(), supersededBy: auditId })
    .where(eq(operationOfLawOutcomes.applicationId, input.applicationId))
  if (node !== null) await tx.delete(appealNodes).where(eq(appealNodes.id, node.id))
  await retireFinalActionClocks(tx, input.applicationId)
  await dropAppealPeriodExpiry(tx, input.applicationId)
  await tx
    .update(clocks)
    .set({ status: 'met', metOn: input.metOn })
    .where(
      and(
        eq(clocks.applicationId, input.applicationId),
        eq(clocks.ruleKey, fired.ruleKey),
        eq(clocks.status, 'lapsed'),
      ),
    )
  if (app.state === 'denied') {
    await reopenOutcomeSeries(tx, input.applicationId, fired.firedOn as CivilDate, signal)
    await restartStoppedClocks(tx, input.applicationId, await townToday(tx, new Date(), signal))
  }
  const rowVersion = app.rowVersion + 1
  await tx
    .update(applications)
    .set({
      state: input.to,
      stateCategory: CORE_STATE_CATEGORY[input.to],
      decidedOn: input.on,
      substep: null,
      rowVersion,
      updatedAt: new Date(),
    })
    .where(eq(applications.id, input.applicationId))
  const feesDeferred = await enterOutcome(tx, actor, input, signal)
  return ok({ feesDeferred, rowVersion })
}
