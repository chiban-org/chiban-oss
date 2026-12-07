import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks } from '@/db/schema'
import { createClock } from '@/features/clocks/startClocks'
import { addOneOffClosure } from '@/features/officeClosures/changeClosures'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import type { CivilDate } from '@/types/civilDate'
import { ok } from '@/types/result'
import { KY_PACK } from './index'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: PermitWorld
let applicationId = ''

beforeEach(async () => {
  setActivePackForTest(null)
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
  applicationId = (await makeApplication(handle.db, world)).applicationId
  setActivePackForTest(KY_PACK)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function startCourtWindow(onDate: string): Promise<string> {
  const pack = loadPack()
  const rule = ruleByKey(pack, 'ky.appeal.court')
  if (rule.kind !== 'clock') throw new Error('not a clock')
  return await handle.db.transaction((tx) =>
    createClock(
      tx,
      {
        owner: { kind: 'application', id: applicationId },
        rule,
        facts: { classification: null, dwellingUnits: null, afterTheFact: false },
        event: rule.startEvent,
        onDate: d(onDate),
        pack,
      },
      signal,
    ),
  )
}

async function dueOf(id: string) {
  const [row] = await handle.db.select().from(clocks).where(eq(clocks.id, id))
  return { computedDue: row?.computedDue, currentDue: row?.currentDue }
}

describe('a Kentucky Circuit Court appeal window and an added office closure', () => {
  it('keeps the window ending on its statutory last day when the office closes that day', async () => {
    const clockId = await startCourtWindow('2027-05-12')
    expect(await dueOf(clockId)).toEqual({ computedDue: '2027-06-11', currentDue: '2027-06-11' })
    expect(
      await addOneOffClosure(
        handle.db,
        world.admin,
        { closedOn: d('2027-06-11'), reason: 'Water main' },
        signal,
        new Date('2027-06-01T12:00:00Z'),
      ),
    ).toEqual(ok({ movedClocks: 0, movedDeadlines: 0 }))
    expect(await dueOf(clockId)).toEqual({ computedDue: '2027-06-11', currentDue: '2027-06-11' })
  })
})
