import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { recordPropertyLocation } from '@/features/notices/propertyLocation'
import { submitBoardApplication } from '@/test/boardFixtures'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { filePetition, firedCase, firedNodeId } from '@/test/mapAmendmentFired'
import type { MapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { transmitOn } from '@/test/mapAmendmentMoves'
import {
  at,
  completedMapAmendment,
  heldCommissionHearing,
  recommend,
  runDaily,
} from '@/test/mapAmendmentSteps'
import { issueListWithRecipients, recipient } from '@/test/noticeFixtures'
import { XX_MA_TYPE_KEY } from '@/test/packs/xx/mapAmendmentRules'

const signal = new AbortController().signal

export const LATE_DENIAL_FORM = {
  outcome: 'denied',
  voted_on: '2027-05-29',
  motion: 'Motion to deny.',
  votes_for: 4,
  votes_against: 3,
  votes_abstain: 0,
  votes_recused: 0,
  body_size: 7,
  basis: 'commission_record',
  findings: 'Traffic.',
}

export function requestForm(on: string) {
  return {
    requested_on: on,
    requested_by: 'aggrieved_person',
    requester_name: 'Rowan Hale',
    status: 'certified',
  }
}

export async function recommendedCase(db: Db, world: MapAmendmentWorld): Promise<string> {
  const app = await completedMapAmendment(db, world)
  const { hearingId } = await heldCommissionHearing(db, world, app)
  await recommend(db, world, app, hearingId, {
    result: 'approve_with_conditions',
    conditions: [{ code: '', text: 'Screen the lot.', precedent: false }],
  })
  return app
}

export async function transmittedCase(db: Db, world: MapAmendmentWorld): Promise<string> {
  const app = await recommendedCase(db, world)
  await transmitOn(db, world, app, '2027-03-20')
  return app
}

export async function lapsedCase(db: Db, world: MapAmendmentWorld): Promise<string> {
  return await completedMapAmendment(db, world)
}

export async function recommendedUnderRegime(db: Db, world: MapAmendmentWorld): Promise<string> {
  await publishLocalOptions(db, world.admin, {
    map_amendment_regime: 'krs_100_2111',
    map_amendment_post_request_deadline: false,
  })
  const app = await completedMapAmendment(db, world)
  const { hearingId } = await heldCommissionHearing(db, world, app)
  await recommend(db, world, app, hearingId, { votedOn: '2027-05-04' })
  return app
}

export async function firedUnderRegime(db: Db, world: MapAmendmentWorld): Promise<string> {
  await publishLocalOptions(db, world.admin, {
    map_amendment_regime: 'krs_100_2111',
    map_amendment_post_request_deadline: false,
  })
  const app = await completedMapAmendment(db, world)
  const { hearingId } = await heldCommissionHearing(db, world, app)
  await recommend(db, world, app, hearingId, { votedOn: '2027-05-04' })
  await runDaily(db, '2027-05-26')
  return app
}

export async function filedWithoutList(
  db: Db,
  world: MapAmendmentWorld,
  withList = false,
): Promise<string> {
  const app = await submitBoardApplication(db, world, XX_MA_TYPE_KEY, '2027-01-04')
  if (withList) await issueListWithRecipients(db, world, app, [recipient(1)], '2027-01-04')
  await recordPropertyLocation(
    db,
    world.staff,
    {
      applicationId: app,
      geographicDescription: null,
      crossStreets: 'Mill Street',
      atIntersection: false,
    },
    signal,
  )
  return app
}

export async function petitionedCase(db: Db, world: MapAmendmentWorld) {
  const app = await firedCase(db, world)
  const filed = await filePetition(
    db,
    world,
    await firedNodeId(db, app),
    '2027-06-12',
    at('2027-06-13'),
  )
  if (!filed.ok) throw new AppError(ErrorIds.DB_INVARIANT, `petition: ${filed.error}`)
  return { app, petitionId: filed.value.nodeId }
}
