import { and, eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { caseTransitions, clocks } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { loadDecisionNotice } from '@/features/applications/decisionNoticeView'
import { summarizeApplications } from '@/features/applications/recordSource'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { conditionsInForce, latestBodyOutcomes } from '@/features/lifecycle/readers/outcomeMoves'
import { loadPublicBodyOutcomes } from '@/features/lifecycle/readers/publicOutcomes'
import { setActivePackForTest } from '@/features/packs/registry'
import { loadPortalBoardRecord } from '@/features/portal/boardRecord'
import { closeAppealPeriods } from '@/jobs/appealsDaily'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { adopt, moveCase } from '@/test/mapAmendmentMoves'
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

async function recommended(
  result: 'approve_with_conditions' | 'disapprove',
  votedOn?: string,
): Promise<string> {
  const app = await completedMapAmendment(handle.db, world)
  const { hearingId } = await heldCommissionHearing(handle.db, world, app)
  await recommend(handle.db, world, app, hearingId, {
    result,
    ...(result === 'approve_with_conditions' ? { conditions: [C1] } : {}),
    ...(votedOn === undefined ? {} : { votedOn }),
  })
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

const closeOn = (id: string, date: string) =>
  moveCase(
    handle.db,
    world.staff,
    { applicationId: id, transitionKey: 'close', effectiveOn: d(date), payload: {} },
    at(date),
  )

beforeAll(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  adopted = await recommended('approve_with_conditions')
  fired = await recommended('approve_with_conditions')
  superseded = await recommended('approve_with_conditions')
  firedDisapproval = await recommended('disapprove')
  await transmit(handle.db, world, adopted)
  const acted = await adopt(handle.db, world, adopted, {
    votedOn: '2027-05-20',
    now: at('2027-05-21'),
    outcome: 'approved_with_conditions',
    conditions: [C2],
    basis: 'commission_record',
    findings: 'The hedge screens the neighbours better.',
    plan_finding: 'agrees_with_plan',
    votes_for: 5,
    votes_against: 2,
  })
  if (!acted.ok) throw new Error(acted.error)
  await runDaily(handle.db, '2027-06-09')
  await handle.db
    .update(caseTransitions)
    .set({ supersededAt: new Date('2027-06-13T15:00:00Z') })
    .where(
      and(
        eq(caseTransitions.caseId, superseded),
        eq(caseTransitions.transitionKey, 'recommendation_final'),
      ),
    )
})
afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('outcome visibility from the operative decision move', () => {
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
    expect((await latestBodyOutcomes(handle.db, [adopted])).get(adopted)).toMatchObject({
      outcome: 'approved_with_conditions',
      boardKind: 'council',
      votedOn: '2027-05-20',
      filedOn: null,
      conditions: [C2],
      label: 'Adopted with conditions',
    }))

  it('labels a fired outcome in parcel history on its legal date', async () =>
    expect((await latestBodyOutcomes(handle.db, [fired])).get(fired)).toMatchObject({
      outcome: 'approved_with_conditions',
      boardKind: 'council',
      votedOn: '2027-06-08',
      label: 'Became final by operation of law: approved with conditions',
    }))

  it('lists adopted and fired outcomes publicly, not superseded ones', async () =>
    expect(
      (await loadPublicBodyOutcomes(handle.db, { page: 1 }, signal)).outcomes.map(
        (o) => o.applicationId,
      ),
    ).toEqual([fired, firedDisapproval, adopted]))

  it('states the result of each listed amendment publicly', async () => {
    const { outcomes } = await loadPublicBodyOutcomes(handle.db, { page: 1 }, signal)
    expect(Object.fromEntries(outcomes.map((o) => [o.applicationId, o.result]))).toEqual({
      [adopted]: 'Adopted with conditions',
      [fired]: 'Became final by operation of law: approved with conditions',
      [firedDisapproval]: 'Became final by operation of law: disapproved',
    })
    expect(outcomes.find((o) => o.applicationId === adopted)?.text).toBe(
      'Council adopted the amendment with conditions, final vote May 20, 2027.',
    )
  })

  it('labels adopted and fired outcomes by their result in public parcel history', async () =>
    expect(await publicLabels([adopted, fired, firedDisapproval])).toEqual({
      [adopted]: 'Adopted with conditions',
      [fired]: 'Became final by operation of law: approved with conditions',
      [firedDisapproval]: 'Became final by operation of law: disapproved',
    }))

  it('states the fired outcome in the decision notice from the stored move', async () => {
    const app = await loadApplicationContext(handle.db, fired, signal)
    const notice = app === null ? null : await loadDecisionNotice(handle.db, app)
    expect(notice).toMatchObject({ finalOn: '2027-06-08' })
    expect(notice?.citation).toBe('Vellmora Permit Act 40')
  })

  it('reads the conditions in force', async () => {
    expect(await conditionsInForce(handle.db, adopted)).toEqual([C2])
    expect(await conditionsInForce(handle.db, fired)).toEqual([C1])
    expect(await conditionsInForce(handle.db, superseded)).toEqual([])
  })

  it('keeps the outcome, conditions and public line after the case closes', async () => {
    await handle.db
      .update(clocks)
      .set({ status: 'met', metOn: '2027-06-01' })
      .where(
        and(
          clocksOfApplication(adopted),
          inArray(clocks.ruleKey, ['xx.final.probe', 'xx.ma.certificate']),
        ),
      )
    await runDaily(handle.db, '2027-06-22')
    await handle.db.transaction((tx) => closeAppealPeriods(tx, d('2027-06-22'), signal))
    expect((await closeOn(adopted, '2027-06-22')).ok).toBe(true)
    expect((await latestBodyOutcomes(handle.db, [adopted])).get(adopted)).toMatchObject({
      outcome: 'approved_with_conditions',
      votedOn: '2027-05-20',
    })
    expect(await conditionsInForce(handle.db, adopted)).toEqual([C2])
    expect(await decisionsOf(adopted)).toContain(
      'Council adopted the amendment with conditions, final vote May 20, 2027.',
    )
  })
})
