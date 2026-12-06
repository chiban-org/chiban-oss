import { sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordPropertyLocation } from '@/features/notices/propertyLocation'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { setActivePackForTest } from '@/features/packs/registry'
import { submitBoardApplication } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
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

async function caseRowIsFree(): Promise<boolean> {
  try {
    await handle.db.transaction((tx) =>
      tx.execute(sql`select id from applications where id = ${applicationId} for update nowait`),
    )
    return true
  } catch {
    return false
  }
}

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

  it('waits for an office closure edit before it locks the case', async () => {
    const closure = await holdOpen(handle.db, (tx) => lockClosuresExclusive(tx))
    const running = accept('2027-01-14')
    const waited = await blockedOrSettled(handle.db, running)
    const free = await caseRowIsFree()
    await closure.commit()
    expect(await running).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})
