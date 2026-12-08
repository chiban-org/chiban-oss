import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clockAdjustments, clocks } from '@/db/schema'
import { packById, setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import type { ObjectStore } from '@/features/storage/objectStore'
import { makeTestDb, type TestDb } from '@/test/db'
import { setupElectionWorld } from '@/test/electionWorld'
import { makeTestStore } from '@/test/objectStore'
import { XX_ELECTION_PACK } from '@/test/packs/xx/election'
import { XX_ELECTION_CLOCK_LENGTHS_PACK } from '@/test/packs/xx/vocabulary/clockExtensionsElection'
import { issuesOf } from '@/test/packs/xx/vocabulary/helpers'

const stores = vi.hoisted((): { current: ObjectStore | null } => ({ current: null }))

vi.mock('@/features/storage/objectStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/storage/objectStore')>()),
  getObjectStore: () => stores.current,
}))

let handle: TestDb | null = null

async function worldWith(pack: StatePack) {
  handle = await makeTestDb()
  stores.current = (await makeTestStore()).store
  return await setupElectionWorld(handle.db, pack)
}

afterEach(async () => {
  setActivePackForTest(null)
  await handle?.drop()
  handle = null
})

async function adjustmentsOf(clockId: string) {
  return await (handle as TestDb).db
    .select()
    .from(clockAdjustments)
    .where(eq(clockAdjustments.clockId, clockId))
}

async function electedOn(pack: StatePack, options: { metFirst?: boolean } = {}) {
  const v = await worldWith(pack)
  const app = await v.fileFirstPermit('2027-01-11')
  await v.startDecisionClock(app, '2027-01-15')
  expect(await v.reviewClockOf(app)).toMatchObject({ currentDue: '2027-02-15' })
  if (options.metFirst === true) {
    const running = await v.reviewClockOf(app)
    await (handle as TestDb).db
      .update(clocks)
      .set({ status: 'met', metOn: '2027-01-18' })
      .where(eq(clocks.id, running?.id ?? ''))
  }
  const later = await v.publishClockSetting(45, '2027-01-18')
  expect(await v.elect(app, '2027-01-20', { choice_clock_setting: later })).toMatchObject({
    ok: true,
  })
  return await v.reviewClockOf(app)
}

describe('clock lengths recomputed on a version election', () => {
  it('parses the packs it uses', () => {
    expect(issuesOf(XX_ELECTION_CLOCK_LENGTHS_PACK.manifest)).toEqual([])
    for (const id of ['nh', 'me', 'ky']) expect(issuesOf(packById(id).manifest)).toEqual([])
  })

  it('recomputes a running clock from its start with the elected length', async () => {
    const clock = await electedOn(XX_ELECTION_CLOCK_LENGTHS_PACK)
    expect(clock).toMatchObject({ currentDue: '2027-03-01', status: 'running' })
    expect(await adjustmentsOf(clock?.id ?? '')).toEqual([
      expect.objectContaining({ kind: 'version_election', days: 14, newDue: '2027-03-01' }),
    ])
  })

  it('does not move the due again when the same setting is elected twice', async () => {
    const v = await worldWith(XX_ELECTION_CLOCK_LENGTHS_PACK)
    const app = await v.fileFirstPermit('2027-01-11')
    await v.startDecisionClock(app, '2027-01-15')
    const later = await v.publishClockSetting(45, '2027-01-18')
    for (const on of ['2027-01-20', '2027-01-22']) {
      expect(await v.elect(app, on, { choice_clock_setting: later })).toMatchObject({ ok: true })
    }
    const clock = await v.reviewClockOf(app)
    expect(clock).toMatchObject({ currentDue: '2027-03-01', status: 'running' })
    expect((await adjustmentsOf(clock?.id ?? '')).map((a) => a.kind)).toEqual(['version_election'])
  })

  it('leaves the clock alone without clock_lengths', async () => {
    const clock = await electedOn(XX_ELECTION_PACK)
    expect(clock).toMatchObject({ currentDue: '2027-02-15' })
    expect(await adjustmentsOf(clock?.id ?? '')).toEqual([])
  })

  it('keeps the due of a clock already met', async () => {
    const clock = await electedOn(XX_ELECTION_CLOCK_LENGTHS_PACK, { metFirst: true })
    expect(clock).toMatchObject({ status: 'met', currentDue: '2027-02-15' })
    expect(await adjustmentsOf(clock?.id ?? '')).toEqual([])
  })
})
