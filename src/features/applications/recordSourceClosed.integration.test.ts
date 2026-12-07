import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { summarizeApplications } from '@/features/applications/recordSource'
import { placeHoldOn } from '@/test/appealCaseSteps'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'

const signal = new AbortController().signal
let handle: TestDb
let world: PermitWorld

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
})
afterAll(async () => {
  await handle.drop()
})

async function closedFlagFor(state: string, held = false): Promise<boolean | undefined> {
  const app = await makeApplication(handle.db, world, { state })
  if (held) await placeHoldOn(handle.db, app.applicationId, 'nh.appeal_suspension', '2027-03-05')
  const [summary] = await summarizeApplications(
    handle.db,
    [app.applicationId],
    { kind: 'actor', actor: world.staff },
    signal,
  )
  return summary?.closed
}

describe('application parcel record closed flag', () => {
  it('is set for expired, closed, denied and withdrawn permits', async () => {
    for (const state of ['expired', 'closed', 'denied', 'withdrawn']) {
      expect(await closedFlagFor(state)).toBe(true)
    }
  })

  it('is not set for permits in progress or in force', async () => {
    for (const state of ['submitted', 'under_review', 'decided', 'issued']) {
      expect(await closedFlagFor(state)).toBe(false)
    }
    expect(await closedFlagFor('issued', true)).toBe(false)
  })
})
