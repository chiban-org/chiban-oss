import { and, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { boardMeetings, clocks, hearings } from '@/db/schema'
import { RecipientRoleSchema } from '@/features/abutters/roles'
import { createBoard } from '@/features/boards/boardAdmin'
import { markComplete } from '@/features/building/completeness'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { recordDetermination } from '@/features/determinations/record'
import { markHearingHeld, markProperlyNoticed, scheduleHearing } from '@/features/hearings/hearings'
import { recordPropertyLocation } from '@/features/notices/propertyLocation'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import { conditionLines, moveCase } from '@/test/mapAmendmentMoves'
import { issueListWithRecipients, proveEverything, recipient } from '@/test/noticeFixtures'
import { scheduleMeetings } from '@/test/packBoards'
import { atSuiteTime } from '@/test/packSuite/clock'
import type { MapAmendmentPlan } from '@/test/packSuite/mapAmendmentCases'
import { pinAt } from '@/test/packSuite/mapAmendmentPins'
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
    await moveCase(
      db,
      world.staff,
      {
        applicationId: id,
        transitionKey: 'recommend',
        effectiveOn: on,
        payload: {
          outcome: vote.result === 'approve' ? 'approved' : 'approved_with_conditions',
          motion: 'Motion to recommend.',
          votes_for: 5,
          votes_against: 2,
          votes_abstain: 0,
          votes_recused: 0,
          findings: 'The amendment agrees with the comprehensive plan.',
          plan_finding: 'agrees_with_plan',
          evidence_summary: 'Staff report and testimony at the hearing.',
          hearing_id: hearingId,
          ...(vote.conditions.length === 0 ? {} : { conditions: conditionLines(vote.conditions) }),
        },
      },
      atSuiteTime(on),
    ),
  )
  return id
}

export async function transmitted(db: Db, world: SuiteWorld, plan: MapAmendmentPlan, id: string) {
  must(
    'transmit',
    await moveCase(
      db,
      world.staff,
      {
        applicationId: id,
        transitionKey: 'transmit',
        effectiveOn: plan.transmittedOn,
        payload: { recipient: plan.legislativeBody.name },
      },
      atSuiteTime(plan.transmittedOn),
    ),
  )
}

export async function councilAdopts(
  db: Db,
  world: SuiteWorld,
  plan: MapAmendmentPlan,
  id: string,
  votedOn: CivilDate,
) {
  must(
    'council action',
    await moveCase(
      db,
      world.staff,
      {
        applicationId: id,
        transitionKey: 'final_action',
        effectiveOn: votedOn,
        payload: {
          outcome: 'approved_with_conditions',
          motion: 'Motion to act.',
          votes_for: 5,
          votes_against: 2,
          votes_abstain: 0,
          votes_recused: 0,
          findings: '',
          plan_finding: 'agrees_with_plan',
          conditions: conditionLines([plan.condition]),
          body_size: 7,
          basis: 'adopted_recommendation',
        },
      },
      atSuiteTime(votedOn),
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

async function commissionDue(db: Db, applicationId: string): Promise<CivilDate> {
  const [clock] = await db
    .select({ due: clocks.currentDue })
    .from(clocks)
    .where(and(clocksOfApplication(applicationId), eq(clocks.ruleKey, 'ky.ma.commission')))
  if (clock === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no commission clock')
  return clock.due as CivilDate
}

export async function runDaily(db: Db, today: CivilDate): Promise<void> {
  atSuiteTime(today)
  must('daily job', await runJob(db, clocksDailyJob, { today }, signal))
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
    await moveCase(
      db,
      world.staff,
      {
        applicationId: forwarded,
        transitionKey: 'forward',
        effectiveOn: await commissionDue(db, forwarded),
        payload: {},
      },
      atSuiteTime(plan.forwarded.forwardedOn),
    ),
  )
  await transmitted(db, world, plan, adopted)
  await transmitted(db, world, plan, byLaw)
  await councilAdopts(db, world, plan, adopted, plan.adopted.votedOn)
  const pins = [
    { label: plan.adopted.label, text: await pinAt(db, world, adopted, plan.adopted.votedOn) },
  ]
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
