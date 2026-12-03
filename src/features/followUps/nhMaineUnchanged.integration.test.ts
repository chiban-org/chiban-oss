import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startClocksFor } from '@/features/clocks/startClocks'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { moveApplication } from '@/test/followUpFixtures'
import { clockRows } from '@/test/triggerClockFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const ISSUED_ON = '2027-05-03' as CivilDate
let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
})
afterEach(async () => {
  await handle.drop()
})

async function issuedNhPermitWithClocks(): Promise<string> {
  const made = await makeApplication(handle.db, world, { state: 'issued', issuedOn: ISSUED_ON })
  await handle.db.transaction((tx) =>
    startClocksFor(tx, made.applicationId, 'permit_issued', ISSUED_ON, signal),
  )
  return made.applicationId
}

describe('follow-ups leave nh unchanged', () => {
  it('closing an nh permit stops every running clock as before', async () => {
    const id = await issuedNhPermitWithClocks()
    expect((await clockRows(handle.db, id)).some((c) => c.status === 'running')).toBe(true)
    await moveApplication(handle.db, world.staff, {
      applicationId: id,
      to: 'closed',
      cutover: true,
    })
    expect((await clockRows(handle.db, id)).every((c) => c.status !== 'running')).toBe(true)
  })
})
