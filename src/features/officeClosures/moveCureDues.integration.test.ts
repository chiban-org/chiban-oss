import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { cureNotices, officeClosures } from '@/db/schema'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { moveOpenSubjectDues } from '@/features/officeClosures/moveSubjectDues'
import { setActivePackForTest } from '@/features/packs/registry'
import { CURE_DUE, cureHelpers } from '@/test/cureFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { type EnforcementWorld, setupEnforcementWorld } from '@/test/enforcementFixtures'
import { XX_CURE } from '@/test/packs/xx/cure'

const signal = new AbortController().signal
const systemActor = { kind: 'system', job: 'office-closure' } as const
let handle: TestDb
let world: EnforcementWorld

beforeAll(() => {
  setActivePackForTest(XX_CURE)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupEnforcementWorld(handle.db)
})
afterEach(async () => {
  await handle.drop()
})

describe('moveOpenSubjectDues for cure notices', () => {
  it('moves a sent notice cure due past a closure on its last day', async () => {
    const cure = cureHelpers(handle.db, world)
    const { caseId, findingIds } = await cure.foundCase()
    await cure.chooseCure(caseId)
    const sent = await cure.send(caseId, findingIds)
    if (!sent.ok) throw new Error(JSON.stringify(sent.error))
    await handle.db.insert(officeClosures).values({
      kind: 'one_off',
      closedOn: CURE_DUE,
      reason: 'Storm',
      addedOn: '2027-03-02',
      addedBy: world.admin.userId,
    })
    const moved = await handle.db.transaction(
      async (tx) =>
        await moveOpenSubjectDues(
          tx,
          systemActor,
          await loadTownCalendar(tx, signal),
          signal,
          CURE_DUE,
        ),
    )
    expect(moved).toBe(1)
    const [row] = await handle.db.select().from(cureNotices).where(eq(cureNotices.caseId, caseId))
    expect((row?.cureDue as { due: string }).due).toBe('2027-03-12')
  })
})
