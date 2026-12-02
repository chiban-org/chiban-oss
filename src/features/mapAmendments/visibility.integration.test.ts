import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { operationOfLawOutcomes } from '@/db/schema'
import { summarizeApplications } from '@/features/applications/recordSource'
import {
  conditionsInForce,
  loadPublicLegislativeOutcomes,
} from '@/features/mapAmendments/legislativeOutcomes'
import { recordLegislativeAction } from '@/features/mapAmendments/recordLegislativeAction'
import { setActivePackForTest } from '@/features/packs/registry'
import { latestDecisions } from '@/features/parcels/boardOutcomes'
import { loadPortalBoardRecord } from '@/features/portal/boardRecord'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import {
  at,
  completedMapAmendment,
  heldCommissionHearing,
  recommend,
  runDaily,
  transmit,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const C1 = { code: 'C1', text: 'Buffer the north line.', precedent: false }
const C2 = { code: 'C1', text: 'Plant a hedge on the north line.', precedent: false }
let handle: TestDb
let world: MapAmendmentWorld
let adopted: string
let fired: string
let superseded: string
let firedDisapproval: string

async function recommended(): Promise<string> {
  const app = await completedMapAmendment(handle.db, world)
  const { hearingId } = await heldCommissionHearing(handle.db, world, app)
  await recommend(handle.db, world, app, hearingId, {
    result: 'approve_with_conditions',
    conditions: [C1],
  })
  return app
}

async function disapproved(): Promise<string> {
  const app = await completedMapAmendment(handle.db, world)
  const { hearingId } = await heldCommissionHearing(handle.db, world, app)
  await recommend(handle.db, world, app, hearingId, { result: 'disapprove' })
  return app
}

async function publicLabels(ids: string[]): Promise<Record<string, string>> {
  const rows = await summarizeApplications(handle.db, ids, { kind: 'public' }, signal)
  return Object.fromEntries(rows.map((r) => [r.recordId, r.status.label]))
}

async function decisionsOf(applicationId: string): Promise<string[]> {
  const record = await loadPortalBoardRecord(handle.db, world.applicant, applicationId, signal)
  if (!record.ok) throw new Error(record.error)
  return record.value.decisions
}

beforeAll(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  adopted = await recommended()
  fired = await recommended()
  superseded = await recommended()
  firedDisapproval = await disapproved()
  await transmit(handle.db, world, adopted)
  const acted = await recordLegislativeAction(
    handle.db,
    world.staff,
    {
      applicationId: adopted,
      votedOn: d('2027-05-20'),
      result: 'adopted_with_conditions',
      path: 'commission_record',
      conditions: [C2],
      findings: 'The hedge screens the neighbours better.',
      planFinding: 'agrees_with_plan',
      votesYes: 5,
      votesNo: 2,
      bodySize: 7,
    },
    signal,
    at('2027-05-21'),
  )
  if (!acted.ok) throw new Error(JSON.stringify(acted.error))
  await runDaily(handle.db, '2027-06-09')
  await handle.db
    .update(operationOfLawOutcomes)
    .set({ supersededAt: new Date('2027-06-13T15:00:00Z') })
    .where(eq(operationOfLawOutcomes.applicationId, superseded))
})
afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('map amendment visibility', () => {
  it('lists the recommendation and the action on the portal board record', async () =>
    expect(await decisionsOf(adopted)).toEqual([
      'Land Board recommended approval with conditions, voted March 10, 2027.',
      'Council adopted the amendment with conditions, final vote May 20, 2027.',
    ]))

  it('shows the fired outcome on the portal board record', async () =>
    expect(await decisionsOf(fired)).toContain(
      'The recommendation became final by operation of law on June 8, 2027.',
    ))

  it('leaves a superseded outcome off the portal board record', async () =>
    expect(await decisionsOf(superseded)).toEqual([
      'Land Board recommended approval with conditions, voted March 10, 2027.',
    ]))

  it('shows the adopted amendment in parcel history', async () =>
    expect((await latestDecisions(handle.db, [adopted])).get(adopted)).toMatchObject({
      outcome: 'approved_with_conditions',
      boardKind: 'council',
      votedOn: '2027-05-20',
      filedOn: null,
      conditions: [C2],
    }))

  it('shows the fired outcome in parcel history on its legal date', async () =>
    expect((await latestDecisions(handle.db, [fired])).get(fired)).toMatchObject({
      outcome: 'approved_with_conditions',
      boardKind: 'council',
      votedOn: '2027-06-08',
    }))

  it('lists adopted and fired outcomes publicly, not superseded ones', async () =>
    expect(
      (await loadPublicLegislativeOutcomes(handle.db, { page: 1 }, signal)).outcomes.map(
        (o) => o.applicationId,
      ),
    ).toEqual([fired, firedDisapproval, adopted]))

  it('states the result of each listed amendment publicly', async () => {
    const { outcomes } = await loadPublicLegislativeOutcomes(handle.db, { page: 1 }, signal)
    expect(Object.fromEntries(outcomes.map((o) => [o.applicationId, o.result]))).toEqual({
      [adopted]: 'Adopted with conditions',
      [fired]: 'Became final by operation of law: approved with conditions',
      [firedDisapproval]: 'Became final by operation of law: disapproved',
    })
  })

  it('labels legislative and fired outcomes by their result in public parcel history', async () =>
    expect(await publicLabels([adopted, fired, firedDisapproval])).toEqual({
      [adopted]: 'Adopted with conditions',
      [fired]: 'Became final by operation of law: approved with conditions',
      [firedDisapproval]: 'Became final by operation of law: disapproved',
    }))

  it('reads the conditions in force', async () => {
    expect(await conditionsInForce(handle.db, adopted)).toEqual([C2])
    expect(await conditionsInForce(handle.db, fired)).toEqual([C1])
    expect(await conditionsInForce(handle.db, superseded)).toEqual([])
  })
})
