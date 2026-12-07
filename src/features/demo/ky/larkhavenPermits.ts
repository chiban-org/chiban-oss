import { markComplete } from '@/features/building/completeness'
import { recordDecision } from '@/features/decisions/recordDecision'
import {
  boardVotes,
  holdNoticedHearing,
  issueAbutterList,
  scheduleBoardHearing,
} from '@/features/demo/ky/larkhavenBoards'
import {
  day,
  type LarkhavenContext,
  noonOf,
  weekdayOnOrBefore,
} from '@/features/demo/ky/larkhavenContext'
import { LARKHAVEN_STORIES } from '@/features/demo/ky/larkhavenStories'
import { actorFor, must, open, type Scenario } from '@/features/demo/seedPermitSupport'
import { recordDetermination } from '@/features/determinations/record'
import { issueApplication } from '@/features/issuance/issueApplication'
import { recordPropertyLocation } from '@/features/notices/propertyLocation'
import { assignReviewer, signOffReview } from '@/features/reviews/assignments'
import { addDays, type CivilDate } from '@/types/civilDate'

async function signedOffReview(ctx: LarkhavenContext, s: Scenario): Promise<void> {
  const reviewer = await actorFor(ctx.db, 'reviewer', ctx.signal)
  const assigned = must(
    await assignReviewer(
      ctx.db,
      ctx.cast.staff,
      { applicationId: s.applicationId, reviewerUserId: reviewer.userId },
      ctx.signal,
    ),
    'review assignment',
  )
  must(
    await signOffReview(ctx.db, reviewer, { assignmentId: assigned.assignmentId }, ctx.signal),
    'review sign-off',
  )
}

async function complete(ctx: LarkhavenContext, s: Scenario, on: CivilDate): Promise<void> {
  must(
    await markComplete(
      ctx.db,
      ctx.cast.staff,
      { applicationId: s.applicationId, completedDate: on },
      ctx.signal,
      noonOf(on),
    ),
    'mark complete',
  )
}

export async function seedLarkhavenCommercialPermit(ctx: LarkhavenContext): Promise<void> {
  const received = weekdayOnOrBefore(day(ctx, -35))
  const s = await open(ctx.db, ctx.cast, ctx.signal, {
    parcel: '012-00-00-003.00',
    title: LARKHAVEN_STORIES.commercialPermit,
    typeKey: 'BP',
    values: {
      description: 'Two-story retail addition to the supply store on Mill Creek Road',
      stories: 2,
      floor_area_sq_ft: '4200',
      occupancy_group: 'M',
      occupant_load: 60,
      church: 'no',
      frozen_food_locker_plant: 'no',
    },
    submittedOn: received,
  })
  const completedOn = weekdayOnOrBefore(addDays(received, 2))
  await complete(ctx, s, completedOn)
  await s.step('under_review', weekdayOnOrBefore(addDays(received, 3)))
  must(
    await recordDetermination(
      ctx.db,
      ctx.cast.staff,
      {
        applicationId: s.applicationId,
        key: 'ky.state_plan_review',
        answer: 'local_building',
        reason: '',
        supplierKey: null,
      },
      ctx.signal,
      noonOf(addDays(received, 4)),
    ),
    'state plan review',
  )
  await signedOffReview(ctx, s)
  await s.step('decided', weekdayOnOrBefore(addDays(received, 10)))
  await s.step('issued', weekdayOnOrBefore(addDays(received, 12)))
}

export async function seedLarkhavenSingleFamily(ctx: LarkhavenContext): Promise<void> {
  const received = weekdayOnOrBefore(day(ctx, -9))
  const s = await open(ctx.db, ctx.cast, ctx.signal, {
    parcel: '012-00-00-005.00',
    title: LARKHAVEN_STORIES.singleFamily,
    typeKey: 'SF',
    values: {
      description: 'New two-story single-family house',
      floor_area_sq_ft: '2150',
    },
    submittedOn: received,
  })
  await complete(ctx, s, weekdayOnOrBefore(addDays(received, 2)))
  await s.step('under_review', weekdayOnOrBefore(addDays(received, 3)))
}

export async function seedLarkhavenConditionalUse(ctx: LarkhavenContext): Promise<void> {
  const heldOn = weekdayOnOrBefore(day(ctx, -20))
  const received = weekdayOnOrBefore(addDays(heldOn, -40))
  const s = await open(ctx.db, ctx.cast, ctx.signal, {
    parcel: '012-00-00-009.00',
    title: LARKHAVEN_STORIES.conditionalUse,
    typeKey: 'CU',
    values: {
      project_description: 'Day care for up to 24 children in the existing school building',
      applicant_name: 'Wrenfield Day School Inc.',
      applicant_mailing_address: 'PO Box 309, Larkhaven, KY 40000',
      is_owner: 'yes',
      conditional_use: 'Day care center',
      zoning_section: 'Larkhaven Zoning Ordinance 4.12(C)',
    },
    submittedOn: received,
  })
  const applicationId = s.applicationId
  must(
    await recordPropertyLocation(
      ctx.db,
      ctx.cast.staff,
      {
        applicationId,
        geographicDescription: null,
        crossStreets: 'Main Street and Larkspur Lane',
        atIntersection: false,
      },
      ctx.signal,
    ),
    'property location',
  )
  for (const [key, answer] of [
    ['ky.residential_district', 'not_near'],
    ['ky.adjoins_other_jurisdiction', 'no'],
  ] as const) {
    must(
      await recordDetermination(
        ctx.db,
        ctx.cast.staff,
        { applicationId, key, answer, reason: '', supplierKey: null },
        ctx.signal,
        noonOf(received),
      ),
      key,
    )
  }
  await issueAbutterList(ctx, applicationId, received)
  const hearing = await scheduleBoardHearing(ctx, applicationId, {
    board: 'board_of_adjustment',
    on: heldOn,
    now: noonOf(received),
  })
  await holdNoticedHearing(
    ctx,
    { ...hearing, applicationId },
    { provedOn: addDays(heldOn, -14), heldOn },
  )
  must(
    await recordDecision(
      ctx.db,
      ctx.cast.staff,
      {
        applicationId,
        hearingId: hearing.hearingId,
        votedOn: heldOn,
        outcome: 'approved_with_conditions',
        motion: 'Move to grant the conditional use permit with the stated condition.',
        votes: boardVotes('board_of_adjustment'),
        findings: 'The day care meets the conditions the zoning ordinance lists for the use.',
        conditions: [
          {
            code: 'C1',
            text: 'Drop-off and pick-up take place on the Main Street side of the lot only.',
            precedent: false,
          },
        ],
      },
      ctx.signal,
      noonOf(heldOn),
    ),
    'conditional use decision',
  )
  const issuedOn = weekdayOnOrBefore(addDays(heldOn, 8))
  must(
    await issueApplication(ctx.db, ctx.cast.staff, { applicationId }, ctx.signal, {
      store: ctx.store,
      now: noonOf(issuedOn),
    }),
    'issue conditional use',
  )
}
