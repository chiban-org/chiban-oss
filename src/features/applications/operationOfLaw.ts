import { and, eq, inArray, isNull, lt } from 'drizzle-orm'
import { JOB_NAMES } from '@/constants/jobNames'
import type { Tx } from '@/db/client'
import { applications, clocks, decisionNotices } from '@/db/schema'
import { addAdministrativeDecisionTx } from '@/features/appeals/adminAppeals'
import { emitFinalActionTaken } from '@/features/applications/finalAction'
import { recordFiredOutcome } from '@/features/applications/firedOutcomes'
import { addOutcomeNodeTx } from '@/features/applications/outcomeNodes'
import { transitionApplication } from '@/features/applications/transition'
import { writeAudit } from '@/features/audit/writeAudit'
import { clockApplicationId } from '@/features/clocks/clockOwner'
import {
  type OperationOfLawEffects,
  operationOfLawEffects,
} from '@/features/clocks/operationOfLawRule'
import { resolveRecommendationFinal } from '@/features/mapAmendments/recommendationFinal'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { addDays, type CivilDate } from '@/types/civilDate'

const SYSTEM_ACTOR = { kind: 'system', job: JOB_NAMES.CLOCKS_DAILY } as const
const OPEN_CLOCK = ['running', 'overdue'] as const
const FIRABLE = ['submitted', 'under_review']
const OWED = ['decided', 'issued']
export const AUTOMATIC_OUTCOME_AUDIT_ACTION = 'application.deemed_refusal'
export const RECOMMENDATION_FINAL_AUDIT_ACTION = 'application.recommendation_final'

type ClockRow = typeof clocks.$inferSelect

interface Found {
  clock: ClockRow
  app: typeof applications.$inferSelect
  effects: OperationOfLawEffects
}

export interface OperationOfLawSweep {
  fired: string[]
  noticeOverdue: string[]
  failures: string[]
  noOutcome: string[]
  feesDeferred: string[]
}

export type FireResult =
  | { kind: 'fired'; feesDeferred: boolean }
  | { kind: 'no_outcome' }
  | { kind: 'failed'; reason: string }

function automaticEffectsOf(ruleKey: string, ruleVersion: number): OperationOfLawEffects | null {
  const effects = operationOfLawEffects(ruleByKey(loadPack(), ruleKey, ruleVersion))
  return effects?.firesAutomatically === true ? effects : null
}

function packFiresAutomatically(): boolean {
  return loadPack().rules.some((r) => operationOfLawEffects(r)?.firesAutomatically === true)
}

async function lockedCandidate(
  tx: Tx,
  listed: ClockRow,
  today: CivilDate,
  effects: OperationOfLawEffects,
): Promise<Found | null> {
  const applicationId = clockApplicationId(listed)
  await tx
    .select({ id: applications.id })
    .from(applications)
    .where(eq(applications.id, applicationId))
    .for('update')
  const [clock] = await tx.select().from(clocks).where(eq(clocks.id, listed.id)).for('update')
  const [app] = await tx.select().from(applications).where(eq(applications.id, applicationId))
  if (clock === undefined || app === undefined) return null
  const open = OPEN_CLOCK.some((s) => s === clock.status)
  if (!open || clock.currentDue >= today) return null
  if (!effects.metByDecisionNotice) return { clock, app, effects }
  const [notice] = await tx
    .select({ id: decisionNotices.applicationId })
    .from(decisionNotices)
    .where(eq(decisionNotices.applicationId, applicationId))
  return notice === undefined ? { clock, app, effects } : null
}

async function moveByLaw(
  tx: Tx,
  found: Found,
  to: 'decided' | 'denied',
  firedOn: CivilDate,
  signal: AbortSignal,
): Promise<FireResult> {
  const { clock, app } = found
  await tx.update(clocks).set({ status: 'lapsed' }).where(eq(clocks.id, clock.id))
  const moved = await transitionApplication(
    tx,
    SYSTEM_ACTOR,
    {
      applicationId: app.id,
      to,
      expectedRowVersion: app.rowVersion,
      onDate: firedOn,
      byOperationOfLaw: true,
    },
    signal,
  )
  if (moved.ok) return { kind: 'fired', feesDeferred: moved.value.feesDeferred === true }
  await tx.update(clocks).set({ status: clock.status }).where(eq(clocks.id, clock.id))
  return { kind: 'failed', reason: `${app.id}: ${JSON.stringify(moved.error)}` }
}

async function auditFiring(
  tx: Tx,
  found: Found,
  action: string,
  firedOn: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  const { clock, app } = found
  await writeAudit(
    tx,
    {
      actor: SYSTEM_ACTOR,
      action,
      entityType: 'application',
      entityId: app.id,
      after: { ruleKey: clock.ruleKey, dueOn: clock.currentDue, firedOn },
    },
    signal,
  )
}

function firedRow(found: Found, firedOn: CivilDate) {
  const { clock, app, effects } = found
  return {
    applicationId: app.id,
    ruleKey: clock.ruleKey,
    ruleVersion: clock.ruleVersion,
    trigger: 'automatic' as const,
    result: effects.result,
    dueOn: clock.currentDue as CivilDate,
    firedOn,
  }
}

async function fireRecommendationFinal(
  tx: Tx,
  found: Found,
  signal: AbortSignal,
): Promise<FireResult> {
  const resolution = await resolveRecommendationFinal(tx, {
    applicationId: found.app.id,
    clock: found.clock,
    effects: found.effects,
  })
  if (resolution.kind === 'no_outcome') return resolution
  const firedOn = addDays(found.clock.currentDue as CivilDate, 1)
  const moved = await moveByLaw(tx, found, resolution.to, firedOn, signal)
  if (moved.kind !== 'fired') return moved
  const { legalEffectiveOn, node } = resolution
  await recordFiredOutcome(tx, { ...firedRow(found, firedOn), legalEffectiveOn })
  await auditFiring(tx, found, RECOMMENDATION_FINAL_AUDIT_ACTION, firedOn, signal)
  await addOutcomeNodeTx(tx, { ...node, applicationId: found.app.id, createdBy: null }, signal)
  await emitFinalActionTaken(
    tx,
    { applicationId: found.app.id, on: legalEffectiveOn, outcome: node.outcome },
    signal,
  )
  return moved
}

async function fire(tx: Tx, found: Found, signal: AbortSignal): Promise<FireResult> {
  const { app, effects } = found
  if (effects.result === 'recommendation_final') {
    return await fireRecommendationFinal(tx, found, signal)
  }
  const firedOn = addDays(found.clock.currentDue as CivilDate, 1)
  const to = effects.resultState
  if (to !== 'decided' && to !== 'denied') {
    return { kind: 'failed', reason: `${app.id}: no state for result ${effects.result}` }
  }
  const moved = await moveByLaw(tx, found, to, firedOn, signal)
  if (moved.kind !== 'fired') return moved
  await recordFiredOutcome(tx, firedRow(found, firedOn))
  await auditFiring(tx, found, AUTOMATIC_OUTCOME_AUDIT_ACTION, firedOn, signal)
  if (effects.showsOutcomeAndAppeal) {
    await addAdministrativeDecisionTx(
      tx,
      { applicationId: app.id, occurredOn: firedOn, createdBy: null, outcome: 'denied' },
      signal,
    )
  }
  await emitFinalActionTaken(tx, { applicationId: app.id, on: firedOn, outcome: 'denied' }, signal)
  return moved
}

function tally(sweep: OperationOfLawSweep, applicationId: string, result: FireResult): void {
  if (result.kind === 'failed') sweep.failures.push(result.reason)
  else if (result.kind === 'no_outcome') sweep.noOutcome.push(applicationId)
  else {
    sweep.fired.push(applicationId)
    if (result.feesDeferred) sweep.feesDeferred.push(applicationId)
  }
}

async function considerClock(
  tx: Tx,
  listed: { clock: ClockRow; state: string },
  today: CivilDate,
  sweep: OperationOfLawSweep,
  fireWith: (found: Found) => Promise<FireResult>,
): Promise<void> {
  const { clock, state } = listed
  const effects = automaticEffectsOf(clock.ruleKey, clock.ruleVersion)
  if (effects === null) return
  if (OWED.includes(state)) {
    const applicationId = clockApplicationId(clock)
    if (effects.metByDecisionNotice && !sweep.noticeOverdue.includes(applicationId)) {
      sweep.noticeOverdue.push(applicationId)
    }
    return
  }
  if (!FIRABLE.includes(state)) return
  const found = await lockedCandidate(tx, clock, today, effects)
  if (found === null || !FIRABLE.includes(found.app.state)) return
  tally(sweep, clockApplicationId(clock), await fireWith(found))
}

export async function fireAutomaticOutcomes(
  tx: Tx,
  today: CivilDate,
  signal: AbortSignal,
): Promise<OperationOfLawSweep> {
  signal.throwIfAborted()
  const sweep: OperationOfLawSweep = {
    fired: [],
    noticeOverdue: [],
    failures: [],
    noOutcome: [],
    feesDeferred: [],
  }
  if (!packFiresAutomatically()) return sweep
  const past = await tx
    .select({ clock: clocks, state: applications.state })
    .from(clocks)
    .innerJoin(applications, eq(applications.id, clocks.applicationId))
    .where(
      and(
        inArray(clocks.status, [...OPEN_CLOCK]),
        lt(clocks.currentDue, today),
        isNull(applications.lifecycleKey),
      ),
    )
  for (const listed of past) {
    await considerClock(tx, listed, today, sweep, (found) => fire(tx, found, signal))
  }
  return sweep
}
