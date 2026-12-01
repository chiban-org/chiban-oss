import { ME_PACK } from '@packs/me'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { answerFor, answersFor } from '@/features/determinations/answers'
import { recordDetermination } from '@/features/determinations/record'
import { setActivePackForTest } from '@/features/packs/registry'
import {
  recordNoRegionalImpact,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { ME_TEST_CONTACTS } from '@/test/maineAbutterWorld'

const signal = new AbortController().signal
let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('determination answers written by the recorders', () => {
  it('stores the regional impact and DES answers under their pack keys', async () => {
    const world = await setupBoardWorld(handle.db)
    const appId = await submitBoardApplication(handle.db, world, world.pbTypeKey, '2027-02-22')
    await recordNoRegionalImpact(handle.db, world, appId, 'yes')
    await recordDetermination(
      handle.db,
      world.staff,
      {
        applicationId: appId,
        key: 'nh.des_proximity',
        answer: 'within_500ft',
        reason: '',
        supplierKey: null,
      },
      signal,
    )
    expect(await answersFor(handle.db, appId)).toMatchObject([
      {
        determinationKey: 'nh.des_proximity',
        answer: 'within_500ft',
        reason: '',
        suggested: { state: 'unknown' },
      },
      {
        determinationKey: 'nh.regional_impact',
        answer: 'yes',
        reference: null,
        determinedOn: '2027-03-01',
      },
    ])
  })

  it('stores the Maine source water answer with its supplier', async () => {
    const world = await setupBoardWorld(handle.db)
    const appId = await submitBoardApplication(handle.db, world, world.pbTypeKey, '2027-03-24')
    await saveAndPublish(handle.db, world.admin, 'regional_contacts', 'default', ME_TEST_CONTACTS)
    setActivePackForTest(ME_PACK)
    await recordDetermination(
      handle.db,
      world.staff,
      {
        applicationId: appId,
        key: 'me.source_water',
        answer: 'within',
        reason: '',
        supplierKey: 'fernhollow_water',
      },
      signal,
    )
    expect(await answerFor(handle.db, appId, 'me.source_water')).toMatchObject({
      answer: 'within',
      supplierKey: 'fernhollow_water',
    })
  })
})
