import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { moveProblemCopy } from '@/features/lifecycle/moveProblemCopy'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { at16, type LifecycleWorld, openSiteReview } from '@/test/lifecycleFixtures'
import { setupExtensionWorld } from '@/test/packs/xx/vocabulary/clockExtensionsWorld'
import { XX_NOTICES } from '@/test/packs/xx/vocabulary/stepsNotice'
import { submitPanelForm } from '@/test/panelForm'

let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

function record(key: string, entries: Record<string, string>, day: string) {
  return submitPanelForm(handle.db, world.staff, ref, key, entries, at16(day))
}

function publish(publishedOn: string) {
  return record(
    'publish_notice',
    { given_on: '2027-03-16', published_on: publishedOn },
    '2027-03-16',
  )
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupExtensionWorld(handle.db, XX_NOTICES)
  ref = await openSiteReview(handle.db, world, '2027-03-01')
  expect(await record('take_up', { acted_on: '2027-03-01' }, '2027-03-01')).toMatchObject({
    ok: true,
  })
  expect(await record('schedule_hearing', { acted_on: '2027-03-15' }, '2027-03-15')).toMatchObject({
    ok: true,
  })
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a newspaper notice published twice (Vellmora Notice Act 3)', () => {
  it('records two publications a week apart a week before the hearing', async () => {
    expect(await publish('2027-03-01\n2027-03-08')).toMatchObject({ ok: true })
    expect((await caseTransitionsFor(handle.db, ref)).at(-1)?.payload).toEqual({
      given_on: '2027-03-16',
      published_on: '2027-03-01\n2027-03-08',
    })
  })

  it('refuses publications too close together', async () =>
    expect(await publish('2027-03-01\n2027-03-05')).toEqual({
      ok: false,
      error: moveProblemCopy('publications_too_close'),
    }))
})
