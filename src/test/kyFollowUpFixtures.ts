import { KY_PACK } from '@packs/ky'
import { KY_MAP_AMENDMENT_PLAN } from '@packs/ky/scenarios/mapAmendmentCases'
import { asc, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { clocks, type DecisionCondition, feeAssessments } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { followUpRuleKeys } from '@/features/clocks/followUpKeys'
import { recordCounterPayment } from '@/features/counter/counterPayment'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { saveAndPublish } from '@/test/configFixtures'
import { conditionLines, moveCase } from '@/test/mapAmendmentMoves'
import { packStarter } from '@/test/packData'
import { atSuiteTime } from '@/test/packSuite/clock'
import type { MapAmendmentPlan } from '@/test/packSuite/mapAmendmentCases'
import {
  type CommissionVote,
  commissionMeeting,
  createLegislativeBody,
  must,
  recommendedCase,
  runDaily,
  transmitted,
} from '@/test/packSuite/mapAmendments'
import { SUITE_PACKS } from '@/test/packSuite/suitePacks'
import { type SuiteWorld, suiteWorld } from '@/test/packSuite/world'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const PLAN: MapAmendmentPlan = KY_MAP_AMENDMENT_PLAN

let current: { db: Db; world: SuiteWorld } | null = null

function context(): { db: Db; world: SuiteWorld } {
  if (current === null) throw new AppError(ErrorIds.DB_INVARIANT, 'setupKyFollowUps has not run')
  return current
}

export async function setupKyFollowUps(db: Db): Promise<SuiteWorld> {
  const suite = SUITE_PACKS.find((s) => s.id === 'ky')
  if (suite === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no ky suite pack')
  const world = await suiteWorld(db, suite)
  await createLegislativeBody(db, world, PLAN)
  current = { db, world }
  return world
}

const condition = (text: string, index: number): DecisionCondition => ({
  code: `C${index + 1}`,
  text,
  precedent: false,
})

async function recommended(plan: MapAmendmentPlan, vote: CommissionVote): Promise<string> {
  const { db, world } = context()
  const meetingId = await commissionMeeting(db, world, plan.hearingOn)
  const id = await recommendedCase(db, world, plan, meetingId, vote)
  await transmitted(db, world, plan, id)
  return id
}

type LegislativeResult = 'adopted' | 'adopted_with_conditions' | 'denied'

interface CouncilVote {
  votedOn: CivilDate
  result: LegislativeResult
  conditions?: string[]
  enteredOn?: CivilDate
}

const OUTCOME_OF: Readonly<Record<LegislativeResult, string>> = {
  adopted: 'approved',
  adopted_with_conditions: 'approved_with_conditions',
  denied: 'denied',
}

async function councilActs(applicationId: string, vote: CouncilVote): Promise<void> {
  const { db, world } = context()
  const adopting = vote.result !== 'denied'
  const row = await loadCaseRow(db, { kind: 'application', id: applicationId })
  const fired = row?.state === 'final_by_law' || row?.state === 'denied_by_law'
  const conditions = (vote.conditions ?? []).map(condition)
  must(
    'council action',
    await moveCase(
      db,
      world.staff,
      {
        applicationId,
        transitionKey: fired ? 'final_action_late' : 'final_action',
        effectiveOn: vote.votedOn,
        payload: {
          outcome: OUTCOME_OF[vote.result],
          motion: 'Motion to act.',
          votes_for: 5,
          votes_against: 2,
          votes_abstain: 0,
          votes_recused: 0,
          body_size: 7,
          basis: adopting ? 'adopted_recommendation' : 'commission_record',
          findings: adopting ? '' : 'The amendment does not agree with the comprehensive plan.',
          ...(adopting ? { plan_finding: 'agrees_with_plan' } : {}),
          ...(conditions.length === 0 ? {} : { conditions: conditionLines(conditions) }),
        },
      },
      atSuiteTime(vote.enteredOn ?? vote.votedOn),
    ),
  )
}

export async function adoptedWithConditions(input: { votedOn: CivilDate }): Promise<string> {
  const id = await recommended(PLAN, {
    result: 'approve_with_conditions',
    conditions: [PLAN.condition],
  })
  await councilActs(id, {
    votedOn: input.votedOn,
    result: 'adopted_with_conditions',
    conditions: [PLAN.condition.text],
  })
  return id
}

export async function adopted(input: { votedOn: CivilDate }): Promise<string> {
  const id = await recommended(PLAN, { result: 'approve', conditions: [] })
  await councilActs(id, { votedOn: input.votedOn, result: 'adopted' })
  return id
}

export async function adoptRecommendedCase(
  applicationId: string,
  input: { votedOn: CivilDate },
): Promise<void> {
  const { db, world } = context()
  await transmitted(db, world, PLAN, applicationId)
  await councilActs(applicationId, {
    votedOn: input.votedOn,
    result: 'adopted_with_conditions',
    conditions: [PLAN.condition.text],
  })
}

async function setClerkFees(): Promise<void> {
  const { db, world } = context()
  const schedule = packStarter(KY_PACK, 'MA').feeSchedule
  await saveAndPublish(db, world.admin, 'fee_schedule', schedule.key, {
    ...schedule,
    lines: schedule.lines.map((line) => {
      if (line.code === 'clerk_restriction_filing') {
        return { ...line, expr: { op: 'flat', cents: 4600 } }
      }
      if (line.code === 'clerk_restriction_completion') {
        return { ...line, expr: { op: 'flat', cents: 1050 } }
      }
      return line
    }),
  })
}

async function payClerkLines(applicationId: string, paidOn: CivilDate): Promise<void> {
  const { db, world } = context()
  const [assessment] = await db
    .select({ id: feeAssessments.id })
    .from(feeAssessments)
    .where(eq(feeAssessments.applicationId, applicationId))
  const line = (feeCode: string, amountCents: number) => ({
    targetKind: 'fee_assessment_line' as const,
    applicationId,
    feeAssessmentId: assessment?.id ?? '',
    stage: 'at_intake' as const,
    feeCode,
    amountCents,
  })
  must(
    'clerk fees paid',
    await recordCounterPayment(
      db,
      world.staff,
      {
        method: 'cash',
        amountCents: 5650,
        payerName: 'Dana Owner',
        allocations: [
          line('clerk_restriction_filing', 4600),
          line('clerk_restriction_completion', 1050),
        ],
      },
      signal,
      atSuiteTime(paidOn),
    ),
  )
}

export interface FiredRecommendation {
  commissionVotedOn: CivilDate
  result: CommissionVote['result']
  conditions: string[]
  sweepOn: CivilDate
  clerkFeesPaid?: boolean
}

export async function firedRecommendation(input: FiredRecommendation): Promise<string> {
  const { db } = context()
  if (input.clerkFeesPaid === true) await setClerkFees()
  const plan: MapAmendmentPlan = {
    ...PLAN,
    receivedOn: d('2027-03-08'),
    completedOn: d('2027-03-18'),
    hearingOn: input.commissionVotedOn,
    noticesProvedOn: d('2027-04-30'),
    transmittedOn: d('2027-05-18'),
  }
  const id = await recommended(plan, {
    result: input.result,
    conditions: input.conditions.map(condition),
  })
  if (input.clerkFeesPaid === true) await payClerkLines(id, input.commissionVotedOn)
  await runDaily(db, input.sweepOn)
  return id
}

export async function followUpClocks(applicationId: string) {
  const { db } = context()
  const keys = new Set(followUpRuleKeys())
  const rows = await db
    .select()
    .from(clocks)
    .where(clocksOfApplication(applicationId))
    .orderBy(asc(clocks.createdAt), asc(clocks.ruleKey))
  return rows.filter((c) => keys.has(c.ruleKey))
}

export async function lateLegislativeAction(applicationId: string, vote: CouncilVote) {
  await councilActs(applicationId, vote)
}
