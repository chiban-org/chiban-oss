import { markComplete } from '@/features/building/completeness'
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
  voteDayOnOrBefore,
  weekdayOnOrBefore,
} from '@/features/demo/ky/larkhavenContext'
import { LARKHAVEN_STORIES } from '@/features/demo/ky/larkhavenStories'
import { must, open } from '@/features/demo/seedPermitSupport'
import { recordDetermination } from '@/features/determinations/record'
import { recordRecommendation } from '@/features/mapAmendments/recordRecommendation'
import { recordTransmittal } from '@/features/mapAmendments/transmittal'
import { recordPropertyLocation } from '@/features/notices/propertyLocation'
import { addDays, type CivilDate } from '@/types/civilDate'

const DAYS_FROM_FILING_TO_VOTE = 45
const DAYS_FROM_VOTE_TO_TRANSMITTAL = 5

interface Rezoning {
  title: string
  parcel: string
  description: string
  currentZone: string
  requestedZone: string
  crossStreets: string
  votedOn: CivilDate
}

async function recommendedRezoning(ctx: LarkhavenContext, rezoning: Rezoning): Promise<void> {
  const received = weekdayOnOrBefore(addDays(rezoning.votedOn, -DAYS_FROM_FILING_TO_VOTE))
  const s = await open(ctx.db, ctx.cast, ctx.signal, {
    parcel: rezoning.parcel,
    title: rezoning.title,
    typeKey: 'MA',
    values: {
      project_description: rezoning.description,
      current_zone: rezoning.currentZone,
      requested_zone: rezoning.requestedZone,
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
        crossStreets: rezoning.crossStreets,
        atIntersection: false,
      },
      ctx.signal,
    ),
    'property location',
  )
  must(
    await recordDetermination(
      ctx.db,
      ctx.cast.staff,
      {
        applicationId,
        key: 'ky.adjoins_other_jurisdiction',
        answer: 'no',
        reason: '',
        supplierKey: null,
      },
      ctx.signal,
      noonOf(received),
    ),
    'adjoining jurisdiction',
  )
  await issueAbutterList(ctx, applicationId, received)
  const completedOn = weekdayOnOrBefore(addDays(received, 3))
  must(
    await markComplete(
      ctx.db,
      ctx.cast.staff,
      { applicationId, completedDate: completedOn },
      ctx.signal,
      noonOf(completedOn),
    ),
    'mark complete',
  )
  const hearing = await scheduleBoardHearing(ctx, applicationId, {
    board: 'planning_commission',
    on: rezoning.votedOn,
  })
  await holdNoticedHearing(
    ctx,
    { ...hearing, applicationId },
    { provedOn: addDays(rezoning.votedOn, -20), heldOn: rezoning.votedOn },
  )
  must(
    await recordRecommendation(
      ctx.db,
      ctx.cast.staff,
      {
        applicationId,
        result: 'approve',
        hearingId: hearing.hearingId,
        votedOn: rezoning.votedOn,
        conditions: [],
        findings: 'The amendment agrees with the comprehensive plan.',
        planFinding: 'agrees_with_plan',
        evidenceSummary: 'Staff report and testimony at the hearing.',
        votes: boardVotes('planning_commission'),
      },
      ctx.signal,
      noonOf(rezoning.votedOn),
    ),
    'recommendation',
  )
  const transmittedOn = addDays(rezoning.votedOn, DAYS_FROM_VOTE_TO_TRANSMITTAL)
  must(
    await recordTransmittal(
      ctx.db,
      ctx.cast.staff,
      { applicationId, transmittedOn },
      ctx.signal,
      noonOf(transmittedOn),
    ),
    'transmittal',
  )
}

export async function seedLarkhavenRezonings(ctx: LarkhavenContext): Promise<void> {
  await recommendedRezoning(ctx, {
    title: LARKHAVEN_STORIES.rezoningBeforeCouncil,
    parcel: '012-00-00-006.00',
    description: 'Rezone 40 Larkspur Lane from residential to neighborhood business',
    currentZone: 'R-1',
    requestedZone: 'B-1',
    crossStreets: 'Larkspur Lane and Main Street',
    votedOn: voteDayOnOrBefore(day(ctx, -40)),
  })
  await recommendedRezoning(ctx, {
    title: LARKHAVEN_STORIES.rezoningFinalByLaw,
    parcel: '012-00-00-002.00',
    description: 'Rezone 12 Mill Creek Road from agricultural to light industrial',
    currentZone: 'A-1',
    requestedZone: 'I-1',
    crossStreets: 'Mill Creek Road and Larkspur Lane',
    votedOn: voteDayOnOrBefore(day(ctx, -100)),
  })
}
