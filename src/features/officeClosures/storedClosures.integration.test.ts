import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { appealNodes } from '@/db/schema'
import { clocks, officeClosures } from '@/db/schema'
import { windowDue } from '@/features/appeals/routeWindow'
import { createClock } from '@/features/clocks/startClocks'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const RULE_KEY = 'nh.appeal.zba_rehearing'
const START = '2027-01-06'
let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
})
afterEach(async () => {
  await handle.drop()
})

async function windowEnds(): Promise<{ clockDue: string; windowDue: string }> {
  const { applicationId } = await makeApplication(handle.db, world)
  const facts = { classification: null, dwellingUnits: null, afterTheFact: false }
  const rule = ruleByKey(loadPack(), RULE_KEY)
  if (rule.kind !== 'clock') throw new Error('not a clock')
  await handle.db.transaction((tx) =>
    createClock(
      tx,
      {
        owner: { kind: 'application', id: applicationId },
        rule,
        facts,
        event: 'board_vote',
        onDate: d(START),
        pack: loadPack(),
      },
      signal,
    ),
  )
  const [clock] = await handle.db.select().from(clocks)
  const parent = {
    kind: 'administrative_decision',
    occurredOn: START,
  } as typeof appealNodes.$inferSelect
  const due = await windowDue(
    handle.db,
    parent,
    { applicationId: null, ruleKey: RULE_KEY, finality: null },
    signal,
  )
  return { clockDue: clock?.currentDue ?? '', windowDue: due }
}

describe('stored office closures reach the real deadline paths', () => {
  it('a window ending on a Friday with no closure ends that Friday', async () => {
    expect(await windowEnds()).toEqual({ clockDue: '2027-02-05', windowDue: '2027-02-05' })
  })

  it('a stored one-off closure on the last day rolls a created clock and the window past it', async () => {
    await handle.db.insert(officeClosures).values({
      kind: 'one_off',
      closedOn: '2027-02-05',
      reason: 'Storm',
      addedOn: '2027-01-04',
      addedBy: world.staff.userId,
    })
    expect(await windowEnds()).toEqual({ clockDue: '2027-02-08', windowDue: '2027-02-08' })
  })
})
