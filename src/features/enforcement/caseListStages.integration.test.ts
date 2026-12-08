import { KY_PACK } from '@packs/ky'
import { ME_PACK } from '@packs/me'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import { caseListFacets, listCasePage } from '@/features/enforcement/caseList'
import { caseStageTabs } from '@/features/enforcement/caseListChips'
import { readCasesView } from '@/features/enforcement/caseListParams'
import { openEnforcementCase } from '@/features/enforcement/cases'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { seedParcelWorld, staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const NOW = new Date('2027-03-02T15:00:00Z')
const TODAY = '2027-03-02' as CivilDate
let handle: TestDb
let staff: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  await seedParcelWorld(handle.db)
  staff = await staffActor(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function listed(stage: string) {
  const view = readCasesView({ stage })
  const page = await listCasePage(
    handle.db,
    staff,
    { filters: view.filters, limit: 50, offset: 0 },
    TODAY,
    signal,
  )
  const facets = await caseListFacets(handle.db, staff, { filters: view.filters }, TODAY, signal)
  const tab = caseStageTabs(view.params, facets).find((chip) => chip.label === 'Order issued')
  return { total: page.total, orderCount: tab?.count }
}

describe.each([
  ['Maine', ME_PACK],
  ['Kentucky', KY_PACK],
] as [string, StatePack][])('the Order issued tab in %s', (_state, pack) => {
  beforeEach(() => {
    setActivePackForTest(pack)
  })

  it('lists no newly received complaint and counts zero', async () => {
    const opened = await openEnforcementCase(
      handle.db,
      staff,
      { locationText: '14 Birch Lane' },
      signal,
      NOW,
    )
    expect(opened).toMatchObject({ ok: true })
    expect(await listed('order')).toEqual({ total: 0, orderCount: 0 })
    expect((await listed('all')).total).toBe(1)
  })
})
