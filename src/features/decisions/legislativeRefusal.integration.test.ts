import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { boardDecisions } from '@/db/schema'
import { recordDecision } from '@/features/decisions/recordDecision'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  type MapAmendmentWorld,
  setupMapAmendmentWorld,
  stateOf,
} from '@/test/mapAmendmentFixtures'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { XX_MA_TYPE_KEY } from '@/test/packs/xx/mapAmendmentRules'
import type { CivilDate } from '@/types/civilDate'
import { err } from '@/types/result'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: MapAmendmentWorld
let applicationId: string

beforeAll(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  const made = await makeApplication(
    handle.db,
    world,
    { state: 'commission_review', receivedDate: '2027-01-04', completedDate: '2027-01-14' },
    new Date('2027-01-04T15:00:00Z'),
    XX_MA_TYPE_KEY,
  )
  applicationId = made.applicationId
})
afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a commission decision on a map amendment', () => {
  it('refuses a final commission decision on a map amendment', async () => {
    const r = await recordDecision(
      handle.db,
      world.staff,
      {
        applicationId,
        hearingId: null,
        votedOn: d('2027-03-10'),
        outcome: 'approved',
        motion: 'Approve',
        votes: { for: 4, against: 1, abstain: 0, members: [] },
        findings: 'F',
      },
      signal,
      new Date('2027-03-11T15:00:00Z'),
    )
    expect(r).toEqual(err('legislative_body_decides'))
    expect(await stateOf(handle.db, applicationId)).toMatchObject({ state: 'commission_review' })
    const rows = await handle.db
      .select()
      .from(boardDecisions)
      .where(eq(boardDecisions.applicationId, applicationId))
    expect(rows).toHaveLength(0)
  })
})
