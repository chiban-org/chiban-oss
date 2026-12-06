import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordPropertyLocation } from '@/features/notices/propertyLocation'
import { setActivePackForTest } from '@/features/packs/registry'
import { submitBoardApplication } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { issueListWithRecipients, recipient } from '@/test/noticeFixtures'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { XX_MA_TYPE_KEY } from '@/test/packs/xx/mapAmendmentRules'
import type { CivilDate } from '@/types/civilDate'
import { acceptApplication } from './acceptance'

const signal = new AbortController().signal
const NOW = new Date('2027-01-20T15:00:00Z')
let handle: TestDb
let world: MapAmendmentWorld
let applicationId: string

const accept = (completedOn: string) =>
  handle.db.transaction((tx) =>
    acceptApplication(
      tx,
      world.staff,
      { applicationId, completedOn: completedOn as CivilDate },
      signal,
      NOW,
    ),
  )

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  applicationId = await submitBoardApplication(handle.db, world, XX_MA_TYPE_KEY, '2027-01-04')
  await recordPropertyLocation(
    handle.db,
    world.staff,
    {
      applicationId,
      geographicDescription: null,
      crossStreets: 'Mill Street and Ferry Road',
      atIntersection: false,
    },
    signal,
  )
  await issueListWithRecipients(handle.db, world, applicationId, [recipient(1)], '2027-01-04')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('accepting an application as complete on the runner', () => {
  it('refuses a date before the application was received', async () => {
    const refused = await accept('2027-01-03')
    expect(refused.ok ? null : refused.error).toBe('before_receipt')
  })
})
