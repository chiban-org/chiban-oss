import { inArray } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { recordFiredOutcome, shownOutcomeOf } from '@/features/applications/firedOutcomes'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_OPERATION_OF_LAW } from '@/test/packs/xx/operationOfLaw'
import type { CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate
let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('shownOutcomeOf', () => {
  it('shows a fired outcome only when its rule shows the outcome', async () => {
    const applicationId = (await makeApplication(handle.db, world, { state: 'denied' }))
      .applicationId
    const requested = (await makeApplication(handle.db, world, { state: 'decided' })).applicationId
    const unknown = (await makeApplication(handle.db, world, { state: 'denied' })).applicationId
    await handle.db
      .update(applications)
      .set({ lifecycleKey: null, lifecycleVersion: null })
      .where(inArray(applications.id, [applicationId, requested, unknown]))
    setActivePackForTest(XX_OPERATION_OF_LAW)
    await handle.db.transaction((tx) =>
      recordFiredOutcome(tx, {
        applicationId,
        ruleKey: 'xx.bp.decision',
        ruleVersion: 1,
        trigger: 'automatic',
        result: 'refused',
        dueOn: d('2027-03-22'),
        firedOn: d('2027-03-23'),
      }),
    )
    expect(await shownOutcomeOf(handle.db, applicationId)).toEqual({
      result: 'refused',
      firedOn: '2027-03-23',
      dueOn: '2027-03-22',
      legalEffectiveOn: null,
      citation: 'Vellmora Permit Act 4',
    })
    await handle.db.transaction((tx) =>
      recordFiredOutcome(tx, {
        applicationId: requested,
        ruleKey: 'xx.zba.hearing',
        ruleVersion: 1,
        trigger: 'on_request',
        result: 'approved',
        dueOn: d('2027-04-16'),
        firedOn: d('2027-04-20'),
      }),
    )
    expect(await shownOutcomeOf(handle.db, requested)).toBeNull()
    await handle.db.transaction((tx) =>
      recordFiredOutcome(tx, {
        applicationId: unknown,
        ruleKey: 'xx.gone',
        ruleVersion: 1,
        trigger: 'automatic',
        result: 'refused',
        dueOn: d('2027-03-22'),
        firedOn: d('2027-03-23'),
      }),
    )
    expect(await shownOutcomeOf(handle.db, unknown)).toBeNull()
  })
})
