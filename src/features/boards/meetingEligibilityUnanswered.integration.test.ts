import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { loadBoardPanel } from '@/features/boards/panelData'
import { recordDetermination } from '@/features/determinations/record'
import { setActivePackForTest } from '@/features/packs/registry'
import { townToday } from '@/features/town/today'
import {
  type BoardWorld,
  scheduleMeetings,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { WETLAND_KEY, xxWetlandLeadPack } from '@/test/packs/xx/wetlandLead'
import { addDays, type CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const pack = xxWetlandLeadPack(false)
let handle: TestDb
let world: BoardWorld
let today: CivilDate

beforeAll(() => {
  setActivePackForTest(pack)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, { pack, classificationKey: 'xx.board_variance' })
  today = await townToday(handle.db, new Date(), signal)
  await scheduleMeetings(handle.db, world.staff, 'appeals', [
    addDays(today, 12),
    addDays(today, 30),
  ])
})
afterEach(async () => {
  await handle.drop()
})

async function noticeable(applicationId: string): Promise<(boolean | undefined)[]> {
  const panel = await loadBoardPanel(handle.db, world.staff, applicationId, signal)
  const byDate = new Map(panel?.meetings.map((m) => [m.date, m.noticeable]))
  return [12, 30].map((d) => byDate.get(addDays(today, d)))
}

async function variance(answer: string | null): Promise<string> {
  const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, addDays(today, -20))
  if (answer !== null) {
    const recorded = await recordDetermination(
      handle.db,
      world.staff,
      { applicationId: id, key: WETLAND_KEY, answer, reason: '', supplierKey: null },
      signal,
    )
    expect(recorded.ok).toBe(true)
  }
  return id
}

describe('meeting eligibility with a longer notice lead when a determination does not hold', () => {
  it('holds an unanswered application to the longer lead the false answer would need', async () => {
    expect(await noticeable(await variance(null))).toEqual([false, true])
  })

  it('holds an application answered false to the longer lead', async () => {
    expect(await noticeable(await variance('outside'))).toEqual([false, true])
  })

  it('allows the nearer meeting once the answer that shortens the lead is recorded', async () => {
    expect(await noticeable(await variance('inside'))).toEqual([true, true])
  })
})
