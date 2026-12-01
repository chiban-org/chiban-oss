import { and, eq, inArray, lt } from 'drizzle-orm'
import { JOB_NAMES } from '@/constants/jobNames'
import type { Tx } from '@/db/client'
import { applications, clocks, decisionNotices } from '@/db/schema'
import { addAdministrativeDecisionTx } from '@/features/appeals/adminAppeals'
import { recordFiredOutcome } from '@/features/applications/firedOutcomes'
import { transitionApplication } from '@/features/applications/transition'
import { writeAudit } from '@/features/audit/writeAudit'
import {
  type OperationOfLawEffects,
  operationOfLawEffects,
} from '@/features/clocks/operationOfLawRule'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { addDays, type CivilDate } from '@/types/civilDate'

const SYSTEM_ACTOR = { kind: 'system', job: JOB_NAMES.CLOCKS_DAILY } as const
const OPEN_CLOCK = ['running', 'overdue'] as const
const FIRABLE = ['submitted', 'under_review']
const OWED = ['decided', 'issued']
export const AUTOMATIC_OUTCOME_AUDIT_ACTION = 'application.deemed_refusal'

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
}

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
  const applicationId = listed.applicationId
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

async function fire(
  tx: Tx,
  found: Found,
  signal: AbortSignal,
  move: typeof transitionApplication,
): Promise<string | null> {
  const { clock, app, effects } = found
  const firedOn = addDays(clock.currentDue as CivilDate, 1)
  const to = effects.resultState
  if (to === null) return `${app.id}: no state for result ${effects.result}`
  await tx.update(clocks).set({ status: 'lapsed' }).where(eq(clocks.id, clock.id))
  const moved = await move(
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
  if (!moved.ok) {
    await tx.update(clocks).set({ status: clock.status }).where(eq(clocks.id, clock.id))
    return `${app.id}: ${JSON.stringify(moved.error)}`
  }
  await recordFiredOutcome(tx, {
    applicationId: app.id,
    ruleKey: clock.ruleKey,
    ruleVersion: clock.ruleVersion,
    trigger: 'automatic',
    result: effects.result,
    dueOn: clock.currentDue as CivilDate,
    firedOn,
  })
  await writeAudit(
    tx,
    {
      actor: SYSTEM_ACTOR,
      action: AUTOMATIC_OUTCOME_AUDIT_ACTION,
      entityType: 'application',
      entityId: app.id,
      after: { ruleKey: clock.ruleKey, dueOn: clock.currentDue, firedOn },
    },
    signal,
  )
  if (effects.showsOutcomeAndAppeal) {
    await addAdministrativeDecisionTx(
      tx,
      { applicationId: app.id, occurredOn: firedOn, createdBy: null, outcome: 'denied' },
      signal,
    )
  }
  return null
}

async function considerClock(
  tx: Tx,
  listed: { clock: ClockRow; state: string },
  today: CivilDate,
  sweep: OperationOfLawSweep,
  fireWith: (found: Found) => Promise<string | null>,
): Promise<void> {
  const { clock, state } = listed
  const effects = automaticEffectsOf(clock.ruleKey, clock.ruleVersion)
  if (effects === null) return
  if (OWED.includes(state)) {
    if (effects.metByDecisionNotice && !sweep.noticeOverdue.includes(clock.applicationId)) {
      sweep.noticeOverdue.push(clock.applicationId)
    }
    return
  }
  if (!FIRABLE.includes(state)) return
  const found = await lockedCandidate(tx, clock, today, effects)
  if (found === null || !FIRABLE.includes(found.app.state)) return
  const failure = await fireWith(found)
  if (failure === null) sweep.fired.push(clock.applicationId)
  else sweep.failures.push(failure)
}

export async function fireAutomaticOutcomes(
  tx: Tx,
  today: CivilDate,
  signal: AbortSignal,
  move: typeof transitionApplication = transitionApplication,
): Promise<OperationOfLawSweep> {
  signal.throwIfAborted()
  const sweep: OperationOfLawSweep = { fired: [], noticeOverdue: [], failures: [] }
  if (!packFiresAutomatically()) return sweep
  const past = await tx
    .select({ clock: clocks, state: applications.state })
    .from(clocks)
    .innerJoin(applications, eq(applications.id, clocks.applicationId))
    .where(and(inArray(clocks.status, [...OPEN_CLOCK]), lt(clocks.currentDue, today)))
  for (const listed of past) {
    await considerClock(tx, listed, today, sweep, (found) => fire(tx, found, signal, move))
  }
  return sweep
}
