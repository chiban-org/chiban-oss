import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { transitionApplication } from '@/features/applications/transition'
import { recordPropertyLocation } from '@/features/notices/propertyLocation'
import { setActivePackForTest } from '@/features/packs/registry'
import { submitBoardApplication } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  type MapAmendmentWorld,
  setupMapAmendmentWorld,
  stateOf,
} from '@/test/mapAmendmentFixtures'
import { applicationRow } from '@/test/mapAmendmentSteps'
import { issueListWithRecipients, recipient } from '@/test/noticeFixtures'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { XX_MA_TYPE_KEY } from '@/test/packs/xx/mapAmendmentRules'

const signal = new AbortController().signal
const AFTER = new Date('2027-01-20T15:00:00Z')
let handle: TestDb
let world: MapAmendmentWorld
let applicationId: string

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

describe('a submitted map amendment accepted by staff', () => {
  it('offers no plain move to under review', async () => {
    const view = await getStaffApplicationView(handle.db, world.staff, applicationId, AFTER, signal)
    expect(view?.allowedMoves).not.toContain('under_review')
  })

  it('refuses a plain move to under review and leaves it submitted', async () => {
    const row = await applicationRow(handle.db, applicationId)
    const moved = await handle.db.transaction((tx) =>
      transitionApplication(
        tx,
        world.staff,
        { applicationId, to: 'under_review', expectedRowVersion: row.rowVersion },
        signal,
        AFTER,
      ),
    )
    expect(moved.ok ? null : moved.error).toBe('invalid_transition')
    expect(await stateOf(handle.db, applicationId)).toMatchObject({
      state: 'submitted',
      completedDate: null,
    })
  })
})
