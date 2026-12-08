import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linkFactsOf } from '@/features/lifecycle/links/linkedFact'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { LIEN_OF, XX_LIEN_PACK } from '@/test/packs/xx/vocabulary/finesLien'
import { dailyFine, fineCase } from '@/test/packs/xx/vocabulary/finesWorld'
import { submitPanelForm } from '@/test/panelForm'

const at = (day: string) => new Date(`${day}T16:00:00Z`)

const TARGETED_LIEN_PACK: StatePack = {
  ...XX_LIEN_PACK,
  manifest: {
    ...XX_LIEN_PACK.manifest,
    linkKinds: (XX_LIEN_PACK.manifest.linkKinds ?? []).map((k) =>
      k.key === LIEN_OF ? { ...k, targetsMove: true as const } : k,
    ),
  },
}

let handle: TestDb
let staff: Actor
let fined: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(TARGETED_LIEN_PACK)
  staff = (await setupEnforcementWorld(handle.db)).staff
  fined = await fineCase(handle.db, staff, at('2027-01-04'))
  await dailyFine(handle.db, fined, staff, {
    perDayCents: 2500,
    accruesFrom: '2027-02-01',
    accruesUntil: '2027-02-10',
  })
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a lien link that targets a move', () => {
  it('names the move that recorded the lien', async () => {
    const recorded = await submitPanelForm(
      handle.db,
      staff,
      fined,
      'record_lien',
      { acted_on: '2027-03-01', book: '412', page: '77' },
      at('2027-03-01'),
    )
    expect(recorded).toMatchObject({ ok: true })
    const links = await linkFactsOf(handle.db, fined)
    expect(links.filter((l) => l.kind === LIEN_OF).map((l) => l.targetTransition)).toEqual([
      'record_lien',
    ])
  })
})
