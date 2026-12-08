import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caseEvents } from '@/db/schema'
import { appendCaseEvents } from '@/features/lifecycle/store/events'
import { runVocabularySweeps } from '@/features/lifecycle/vocabulary/sweeps'
import { packById, setActivePackForTest } from '@/features/packs/registry'
import { makeApplication, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb

async function eventCount(): Promise<number> {
  return (await handle.db.select({ id: caseEvents.id }).from(caseEvents)).length
}

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(packById('nh'))
  const world = await setupPermitWorld(handle.db)
  const { applicationId } = await makeApplication(handle.db, world, { state: 'under_review' })
  await handle.db.transaction((tx) =>
    appendCaseEvents(
      tx,
      { kind: 'application', id: applicationId },
      [
        {
          key: 'received',
          effectiveOn: '2027-01-04' as CivilDate,
          source: 'reserved',
          sourceId: null,
        },
      ],
      new Date('2027-01-04T12:00:00Z'),
    ),
  )
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the vocabulary sweeps on a pack that declares none of their vocabulary', () => {
  it('fail nothing and append no event', async () => {
    const before = await eventCount()
    expect(before).toBeGreaterThan(0)
    expect(await runVocabularySweeps(handle.db, '2027-01-04' as CivilDate, signal)).toEqual({
      failures: [],
    })
    expect(await eventCount()).toBe(before)
  })
})
