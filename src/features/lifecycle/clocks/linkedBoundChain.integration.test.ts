import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linkPrerequisite } from '@/features/lifecycle/links/prerequisite'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_CT_FOLLOW_KEY,
  XX_FOLLOWS,
  XX_LINKED_CHAIN,
} from '@/test/packs/xx/vocabulary/clockEventsBoundChain'
import {
  type LinkedFloorWorld,
  publishType,
  setupLinkedFloor,
  underReview,
  zoningClock,
} from '@/test/packs/xx/vocabulary/clockEventsBoundsWorld'
import { XX_ZONING_PERMIT } from '@/test/packs/xx/wetlandPrerequisite'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let floor: LinkedFloorWorld
let follow: CaseRef

function record(ref: CaseRef, key: string, entries: Record<string, string>, on: string) {
  return submitPanelForm(handle.db, floor.world.staff, ref, key, entries, at(on))
}

async function followDue(): Promise<string | null | undefined> {
  return (await clocksForCase(handle.db, follow)).find((c) => c.ruleKey === XX_CT_FOLLOW_KEY)
    ?.currentDue
}

beforeEach(async () => {
  handle = await makeTestDb()
  floor = await setupLinkedFloor(handle.db, XX_LINKED_CHAIN)
  await publishType(handle.db, floor.world, {
    key: 'FOL',
    classification: XX_ZONING_PERMIT,
    bindings: [XX_CT_FOLLOW_KEY],
  })
  follow = await underReview(handle.db, floor.world, 'FOL')
  await handle.db.transaction((tx) =>
    linkPrerequisite(
      tx,
      {
        linkKind: XX_FOLLOWS,
        dependent: follow,
        prerequisite: floor.zoning,
        on: '2027-06-02' as CivilDate,
      },
      signal,
    ),
  )
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a linked floor through a chain of cases', () => {
  it('raises the third deadline when the first decision raises the second', async () => {
    const start = { acted_on: '2027-07-01' }
    expect(await record(floor.zoning, 'start_zoning_review', start, '2027-07-01')).toMatchObject({
      ok: true,
    })
    expect(await record(follow, 'start_zoning_review', start, '2027-07-01')).toMatchObject({
      ok: true,
    })
    expect((await zoningClock(handle.db, floor.zoning))?.currentDue).toBe('2027-08-05')
    expect(await followDue()).toBe('2027-08-16')
    const decide = { acted_on: '2027-07-08', outcome: 'approved' }
    expect(await record(floor.wetlands, 'decide', decide, '2027-07-08')).toMatchObject({
      ok: true,
    })
    expect((await zoningClock(handle.db, floor.zoning))?.currentDue).toBe('2027-08-12')
    expect(await followDue()).toBe('2027-08-23')
  })
})
