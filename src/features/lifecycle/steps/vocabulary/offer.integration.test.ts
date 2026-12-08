import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { moveProblemCopy } from '@/features/lifecycle/moveProblemCopy'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { at16, clockRows, type LifecycleWorld, openSiteReview } from '@/test/lifecycleFixtures'
import { setupExtensionWorld } from '@/test/packs/xx/vocabulary/clockExtensionsWorld'
import { XX_OFFER_RESPONSE, XX_OFFERS } from '@/test/packs/xx/vocabulary/stepsOffer'
import { submitPanelValues } from '@/test/packs/xx/vocabulary/stepsPanel'
import { submitPanelForm } from '@/test/panelForm'

let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

function answer(entries: Record<string, string>, day: string) {
  return submitPanelForm(
    handle.db,
    world.staff,
    ref,
    'answer_offer',
    { responded_on: day, ...entries },
    at16(day),
  )
}

async function offered() {
  const taken = await submitPanelForm(
    handle.db,
    world.staff,
    ref,
    'take_up',
    { acted_on: '2027-04-01' },
    at16('2027-04-01'),
  )
  expect(taken).toMatchObject({ ok: true })
  const made = await submitPanelValues(handle.db, world.staff, {
    ref,
    transitionKey: 'offer',
    entries: { offered_on: '2027-04-01', options: ['variance', 'density_bonus'] },
    now: at16('2027-04-01'),
  })
  expect(made).toMatchObject({ ok: true })
}

async function responseClock() {
  return (await clockRows(handle.db, ref)).find(([key]) => key === XX_OFFER_RESPONSE)
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupExtensionWorld(handle.db, XX_OFFERS)
  ref = await openSiteReview(handle.db, world, '2027-04-01')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('offers with listed options (Vellmora Relief Act 2)', () => {
  it('settles the claim on an accepted option', async () => {
    await offered()
    expect(
      await answer({ outcome: 'accepted', accepted_option: 'density_bonus' }, '2027-04-05'),
    ).toMatchObject({ ok: true })
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: 'settled' })
  })

  it('refuses an option the offer did not make', async () => {
    await offered()
    expect(
      await answer({ outcome: 'accepted', accepted_option: 'land_swap' }, '2027-04-05'),
    ).toEqual({ ok: false, error: moveProblemCopy('not_in_earlier:land_swap') })
  })

  it('needs the accepted option on an acceptance', async () => {
    await offered()
    const refused = await answer({ outcome: 'accepted' }, '2027-04-05')
    expect(refused).toMatchObject({ ok: false })
  })

  it('leaves the claim open on a rejection and meets the response clock', async () => {
    await offered()
    expect(await answer({ outcome: 'rejected' }, '2027-04-05')).toMatchObject({ ok: true })
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: 'before_land_board' })
    expect(await responseClock()).toMatchObject({ 5: 'met', 6: '2027-04-05' })
  })
})
