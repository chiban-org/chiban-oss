import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { NOT_ACCEPTED_REASON, summarizeApplications } from '@/features/applications/recordSource'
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

async function labelFor(closureReason: string | null) {
  const app = await makeApplication(handle.db, world, { state: 'denied', closureReason })
  const [summary] = await summarizeApplications(
    handle.db,
    [app.applicationId],
    { kind: 'public' },
    signal,
  )
  return summary?.status
}

describe('a denied application on the parcel record', () => {
  it('reads "Not accepted as complete" when the closure reason says it was not accepted', async () => {
    expect(await labelFor(NOT_ACCEPTED_REASON)).toEqual({
      label: 'Not accepted as complete',
      chip: 'failed',
    })
  })

  it('reads "Denied" for any other closure reason', async () => {
    expect(await labelFor(null)).toEqual({ label: 'Denied', chip: 'failed' })
  })
})
