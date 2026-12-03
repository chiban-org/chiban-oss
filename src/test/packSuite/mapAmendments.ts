import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { boardMeetings, hearings } from '@/db/schema'
import { RecipientRoleSchema } from '@/features/abutters/roles'
import { loadGraphNodeRows } from '@/features/appeals/graphNodeRows'
import { liveFiredOutcome } from '@/features/applications/firedOutcomes'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { createBoard } from '@/features/boards/boardAdmin'
import { markComplete } from '@/features/building/completeness'
import { toGraphNodes } from '@/features/decisions/decisionView'
import { recordDetermination } from '@/features/determinations/record'
import { markHearingHeld, markProperlyNoticed, scheduleHearing } from '@/features/hearings/hearings'
import { recordLegislativeAction } from '@/features/mapAmendments/recordLegislativeAction'
import {
  recordForwardWithoutRecommendation,
  recordRecommendation,
} from '@/features/mapAmendments/recordRecommendation'
import { recordTransmittal } from '@/features/mapAmendments/transmittal'
import { recordPropertyLocation } from '@/features/notices/propertyLocation'
import { getPortalApplicationView } from '@/features/portal/portalView'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import { issueListWithRecipients, proveEverything, recipient } from '@/test/noticeFixtures'
import { scheduleMeetings } from '@/test/packBoards'
import { atSuiteTime } from '@/test/packSuite/clock'
import type { MapAmendmentPlan } from '@/test/packSuite/mapAmendmentCases'
import { type PinSection, renderPin } from '@/test/packSuite/pins'
import { clockRows, stateRows } from '@/test/packSuite/renderApplication'
import { graphRows } from '@/test/packSuite/renderBoard'
import { type SuiteWorld, submitScenario } from '@/test/packSuite/world'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

type Outcome<T> = { ok: true; value: T } | { ok: false; error: unknown }

export function must<T>(step: string, result: Outcome<T>): T {
  if (!result.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, `${step}: ${JSON.stringify(result.error)}`)
  }
  return result.value
}

export async function createLegislativeBody(db: Db, world: SuiteWorld, plan: MapAmendmentPlan) {
  must('legislative body', await createBoard(db, world.admin, plan.legislativeBody, signal))
}

export async function completedCase(
  db: Db,
  world: SuiteWorld,
  plan: MapAmendmentPlan,
): Promise<string> {
  const id = await submitScenario(db, world, plan)
  const location = {
    geographicDescription: plan.geographicDescription,
    crossStreets: plan.crossStreets,
    atIntersection: false,
  }
  must(
    'location',
    await recordPropertyLocation(db, world.staff, { applicationId: id, ...location }, signal),
  )
  const recipients = plan.recipients.map((fixture, index) => ({
    ...recipient(
      index + 1,
      fixture.roles.map((role) => RecipientRoleSchema.parse(role)),
    ),
    name: fixture.name,
  }))
  await issueListWithRecipients(db, world, id, recipients, plan.receivedOn)
  for (const { key, answer } of plan.determinations) {
    must(
      'determination',
      await recordDetermination(
        db,
        world.staff,
        { applicationId: id, key, answer, reason: '', supplierKey: null },
        signal,
        atSuiteTime(plan.receivedOn),
      ),
    )
  }
  must(
    'complete',
    await markComplete(
      db,
      world.staff,
      { applicationId: id, completedDate: plan.completedOn },
      signal,
      atSuiteTime(plan.completedOn),
    ),
  )
  return id
}

export interface CommissionVote {
  result: 'approve' | 'approve_with_conditions'
  conditions: MapAmendmentPlan['condition'][]
}

export async function recommendedCase(
  db: Db,
  world: SuiteWorld,
  plan: MapAmendmentPlan,
  meetingId: string,
  vote: CommissionVote = { result: 'approve_with_conditions', conditions: [plan.condition] },
): Promise<string> {
  const id = await completedCase(db, world, plan)
  const on = plan.hearingOn
  const { hearingId } = must(
    'schedule',
    await scheduleHearing(
      db,
      world.staff,
      { applicationId: id, meetingId, kind: 'public_hearing' },
      signal,
    ),
  )
  const [hearing] = await db.select().from(hearings).where(eq(hearings.id, hearingId))
  await proveEverything(
    db,
    world,
    id,
    hearing?.noticeSetId ?? '',
    plan.noticesProvedOn,
    atSuiteTime(on),
  )
  must('noticed', await markProperlyNoticed(db, world.staff, hearingId, signal, atSuiteTime(on)))
  must(
    'held',
    await markHearingHeld(db, world.staff, { hearingId, heldOn: on }, signal, atSuiteTime(on)),
  )
  must(
    'recommend',
    await recordRecommendation(
      db,
      world.staff,
      {
        applicationId: id,
        result: vote.result,
        hearingId,
        votedOn: on,
        conditions: [...vote.conditions],
        findings: 'The amendment agrees with the comprehensive plan.',
        planFinding: 'agrees_with_plan',
        evidenceSummary: 'Staff report and testimony at the hearing.',
        votes: { for: 5, against: 2, abstain: 0, members: [] },
      },
      signal,
      atSuiteTime(on),
    ),
  )
  return id
}

export async function transmitted(db: Db, world: SuiteWorld, plan: MapAmendmentPlan, id: string) {
  must(
    'transmit',
    await recordTransmittal(
      db,
      world.staff,
      { applicationId: id, transmittedOn: plan.transmittedOn },
      signal,
      atSuiteTime(plan.transmittedOn),
    ),
  )
}

export async function commissionMeeting(db: Db, world: SuiteWorld, on: CivilDate): Promise<string> {
  await scheduleMeetings(db, world.staff, 'planning', [on])
  const [meeting] = await db
    .select({ id: boardMeetings.id })
    .from(boardMeetings)
    .where(eq(boardMeetings.meetingDate, on))
  if (meeting === undefined) throw new AppError(ErrorIds.DB_INVARIANT, `no meeting on ${on}`)
  return meeting.id
}

export async function runDaily(db: Db, today: CivilDate): Promise<void> {
  atSuiteTime(today)
  must('daily job', await runJob(db, clocksDailyJob, { today }, signal))
}

async function firedRows(db: Db, id: string): Promise<(string | null)[][]> {
  const fired = await liveFiredOutcome(db, id)
  if (fired === null) return [['none']]
  return [
    ['Result', fired.result],
    ['Due', fired.dueOn],
    ['Fired', fired.firedOn],
    ['Legal date', fired.legalEffectiveOn],
  ]
}

async function pinAt(db: Db, world: SuiteWorld, id: string, today: CivilDate): Promise<string> {
  const now = atSuiteTime(today)
  const staff = await getStaffApplicationView(db, world.staff, id, now, signal)
  if (staff === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no staff view for the case')
  const portal = await getPortalApplicationView(db, world.applicant, id, signal, now)
  const nodes = await toGraphNodes(db, await loadGraphNodeRows(db, id), signal)
  const sections: PinSection[] = [
    { title: 'Clocks', rows: clockRows(staff.clocks) },
    { title: 'State', rows: stateRows(staff, portal.ok ? portal.value : null) },
    { title: 'Appeal graph', rows: nodes.length === 0 ? [['none']] : graphRows(nodes) },
    { title: 'Outcome by operation of law', rows: await firedRows(db, id), ordered: true },
  ]
  return renderPin(sections)
}

export async function mapAmendmentPins(
  db: Db,
  world: SuiteWorld,
  plan: MapAmendmentPlan,
): Promise<{ label: string; text: string }[]> {
  await createLegislativeBody(db, world, plan)
  const meetingId = await commissionMeeting(db, world, plan.hearingOn)
  const adopted = await recommendedCase(db, world, plan, meetingId)
  const byLaw = await recommendedCase(db, world, plan, meetingId)
  const forwarded = await completedCase(db, world, plan)
  must(
    'forward',
    await recordForwardWithoutRecommendation(
      db,
      world.staff,
      { applicationId: forwarded },
      signal,
      atSuiteTime(plan.forwarded.forwardedOn),
    ),
  )
  await transmitted(db, world, plan, adopted)
  await transmitted(db, world, plan, byLaw)
  const { votedOn } = plan.adopted
  must(
    'council action',
    await recordLegislativeAction(
      db,
      world.staff,
      {
        applicationId: adopted,
        votedOn,
        result: 'adopted_with_conditions',
        path: 'adopted_recommendation',
        conditions: [plan.condition],
        findings: '',
        planFinding: 'agrees_with_plan',
        votesYes: 5,
        votesNo: 2,
        bodySize: 7,
      },
      signal,
      atSuiteTime(votedOn),
    ),
  )
  const pins = [{ label: plan.adopted.label, text: await pinAt(db, world, adopted, votedOn) }]
  await runDaily(db, plan.finalByLaw.dailyRunOn)
  pins.push({
    label: plan.finalByLaw.label,
    text: await pinAt(db, world, byLaw, plan.finalByLaw.dailyRunOn),
  })
  await runDaily(db, plan.forwarded.dailyRunOn)
  pins.push({
    label: plan.forwarded.label,
    text: await pinAt(db, world, forwarded, plan.forwarded.dailyRunOn),
  })
  return pins
}
