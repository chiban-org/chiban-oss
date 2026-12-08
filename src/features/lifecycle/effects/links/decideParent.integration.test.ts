import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { recordDisqualification } from '@/features/lifecycle/disqualifications/store'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import { at16, type LifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_CHALLENGE_TYPE_KEY } from '@/test/packs/xx/hookKeys'
import { XX_PLAIN_WRIT_OF, XX_WRIT_OF, XX_WRIT_PACK } from '@/test/packs/xx/vocabulary/linksWrit'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

let handle: TestDb
let world: LifecycleWorld
let parent: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db, XX_WRIT_PACK)
  parent = await openHookCase(handle.db, world, '2027-04-01')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function writCase(linkKind: string): Promise<CaseRef> {
  const made = await openHookCase(handle.db, world, '2027-04-05', XX_CHALLENGE_TYPE_KEY)
  await handle.db.transaction((tx) =>
    linkCases(tx, {
      linkKind,
      from: made,
      to: parent,
      targetTransitionId: null,
      createdOn: '2027-04-05' as CivilDate,
    }),
  )
  return made
}

function rule(child: CaseRef, transitionKey: string) {
  return submitPanelForm(
    handle.db,
    world.staff,
    child,
    transitionKey,
    { ruled_on: '2027-05-03', outcome: 'granted', court: 'Vellmora Superior Court', docket: 'W-1' },
    at16('2027-05-03'),
  )
}

describe('decide_parent', () => {
  it("moves the parent through its court ruling with the child's date and decider", async () => {
    const child = await writCase(XX_WRIT_OF)
    expect(await rule(child, 'grant_writ')).toMatchObject({ ok: true })
    expect(await loadCaseRow(handle.db, parent)).toMatchObject({ state: 'granted' })
    expect((await caseTransitionsFor(handle.db, parent)).at(-1)).toMatchObject({
      transitionKey: 'writ_decides',
      fromState: 'open',
      toState: 'granted',
      effectiveOn: '2027-05-03',
      decidedBy: { kind: 'reserved', actor: 'court' },
      payload: {
        outcome: 'granted',
        ruled_on: '2027-05-03',
        court: 'Vellmora Superior Court',
        docket: 'W-1',
      },
    })
  })

  it('fails the move and writes nothing through a link kind that does not decide its parent', async () => {
    const child = await writCase(XX_PLAIN_WRIT_OF)
    const before = await caseTransitionsFor(handle.db, parent)
    expect(await rule(child, 'grant_plain_writ')).toEqual({
      ok: false,
      error: 'This step could not be completed.',
    })
    expect(await loadCaseRow(handle.db, child)).toMatchObject({ state: 'filed' })
    expect(await loadCaseRow(handle.db, parent)).toMatchObject({ state: 'open' })
    expect(await caseTransitionsFor(handle.db, parent)).toEqual(before)
    expect(await caseTransitionsFor(handle.db, child)).toEqual([])
  })
})

describe('decide_parent by an authorized official', () => {
  const byOfficial = (child: CaseRef) =>
    submitPanelForm(
      handle.db,
      world.staff,
      child,
      'grant_by_official',
      { acted_on: '2027-05-03' },
      at16('2027-05-03'),
    )

  it('moves the parent with the official as its decider', async () => {
    const child = await writCase(XX_WRIT_OF)
    expect(await byOfficial(child)).toMatchObject({ ok: true })
    expect(await loadCaseRow(handle.db, parent)).toMatchObject({ state: 'granted' })
    expect((await caseTransitionsFor(handle.db, parent)).at(-1)).toMatchObject({
      transitionKey: 'official_decides',
      effectiveOn: '2027-05-03',
      decidedBy: { kind: 'person', userId: world.staff.userId },
    })
  })

  it('refuses an official disqualified on the parent and writes nothing', async () => {
    const child = await writCase(XX_WRIT_OF)
    await handle.db.transaction((tx) =>
      recordDisqualification(
        tx,
        world.staff,
        {
          case: parent,
          userId: world.staff.userId,
          ground: 'Owns an abutting lot',
          kind: 'recused',
          recordedOn: '2027-04-20' as CivilDate,
        },
        new AbortController().signal,
      ),
    )
    const before = await caseTransitionsFor(handle.db, parent)
    expect(await byOfficial(child)).toMatchObject({ ok: false })
    expect(await caseTransitionsFor(handle.db, parent)).toEqual(before)
    expect(await loadCaseRow(handle.db, child)).toMatchObject({ state: 'filed' })
  })
})
