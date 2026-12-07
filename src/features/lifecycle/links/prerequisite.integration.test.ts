import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linkPrerequisite } from '@/features/lifecycle/links/prerequisite'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_WETLAND_PREREQUISITE,
  XX_WETLANDS_FOR,
  XX_WETLANDS_PERMIT,
  XX_ZONING_PERMIT,
} from '@/test/packs/xx/wetlandPrerequisite'
import { postMoveForm, submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const DECIDE_ENTRIES = { acted_on: '2027-05-02', outcome: 'approved' }
let handle: TestDb
let world: AppLifecycleWorld

const ref = (id: string): CaseRef => ({ kind: 'application', id })

async function publishType(key: string, classification: string): Promise<void> {
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    key,
    appTypeBody({
      key,
      prefix: key,
      classification,
      bindings: [],
      workflow: { substeps: [], closesOn: 'staff_closes', reviewRequired: false },
    }),
  )
}

async function underReview(typeKey: string): Promise<string> {
  const made = await makeApplication(
    handle.db,
    world,
    { state: 'under_review' },
    at('2027-04-01'),
    typeKey,
  )
  return made.applicationId
}

async function linkWetlands(wetland: string, zonings: string[]): Promise<void> {
  await handle.db.transaction(async (tx) => {
    for (const zoning of zonings) {
      await linkPrerequisite(
        tx,
        {
          linkKind: XX_WETLANDS_FOR,
          dependent: ref(zoning),
          prerequisite: ref(wetland),
          on: '2027-04-02' as CivilDate,
        },
        signal,
      )
    }
  })
}

async function decide(id: string, on: string) {
  const done = await submitPanelForm(
    handle.db,
    world.staff,
    ref(id),
    'decide',
    { ...DECIDE_ENTRIES, acted_on: on },
    at(on),
  )
  expect(done).toMatchObject({ ok: true })
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_WETLAND_PREREQUISITE)
  await publishType('WET', XX_WETLANDS_PERMIT)
  await publishType('ZON', XX_ZONING_PERMIT)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a wetlands permit serving two zoning cases (Conn. Gen. Stat. §8-3(g))', () => {
  it('waits for both wetlands decisions before either zoning case decides', async () => {
    const wetlandA = await underReview('WET')
    const wetlandB = await underReview('WET')
    const zoning1 = await underReview('ZON')
    const zoning2 = await underReview('ZON')
    await linkWetlands(wetlandA, [zoning1, zoning2])
    await linkWetlands(wetlandB, [zoning1])
    await decide(wetlandA, '2027-05-01')
    const blocked = await blockedMoves(
      handle.db,
      ref(zoning1),
      world.staff,
      signal,
      at('2027-05-02'),
    )
    expect(blocked.map((b) => b.transitionKey)).toContain('decide')
    expect(
      await postMoveForm(handle.db, world.staff, {
        ref: ref(zoning1),
        transitionKey: 'decide',
        rowVersion: 1,
        values: DECIDE_ENTRIES,
        now: at('2027-05-02'),
      }),
    ).toMatchObject({ ok: false })
    expect(
      await submitPanelForm(
        handle.db,
        world.staff,
        ref(zoning2),
        'decide',
        DECIDE_ENTRIES,
        at('2027-05-02'),
      ),
    ).toMatchObject({ ok: true })
  })

  it('lets a zoning case with no wetlands permit decide', async () => {
    const zoning = await underReview('ZON')
    expect(
      await submitPanelForm(
        handle.db,
        world.staff,
        ref(zoning),
        'decide',
        DECIDE_ENTRIES,
        at('2027-05-02'),
      ),
    ).toMatchObject({ ok: true })
  })

  it('links a wetlands permit to a zoning case once', async () => {
    const wetland = await underReview('WET')
    const zoning = await underReview('ZON')
    await linkWetlands(wetland, [zoning])
    await linkWetlands(wetland, [zoning])
    const rows = await handle.db.query.caseLinks.findMany()
    expect(rows).toHaveLength(1)
  })
})
