import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordEnforcementAppeal } from '@/features/enforcement/appeals'
import { loadCaseDetail } from '@/features/enforcement/caseDetail'
import { EVERY_CASE_ABILITY } from '@/features/enforcement/caseNextStep'
import { stayBanner, stayFor } from '@/features/enforcement/stay'
import { planCaseWork } from '@/features/enforcement/workPlan'
import { packById, setActivePackForTest } from '@/features/packs/registry'
import type { Lifecycle, StatePack } from '@/features/packs/schema'
import type { ObjectStore } from '@/features/storage/objectStore'
import { makeTestDb, type TestDb } from '@/test/db'
import { at } from '@/test/enforcementCaseFixtures'
import { issuedOrder, must, setupEnforcementWorld } from '@/test/enforcementFixtures'
import { makeTestStore } from '@/test/objectStore'
import type { CivilDate } from '@/types/civilDate'
import { NH_BUILDING_ORDER_APPEAL_KEY } from './lifecycles/enforcementAppeals'

const signal = new AbortController().signal
const ZONING_STAY = { label: 'RSA 676:6', url: 'https://gc.nh.gov/rsa/html/LXIV/676/676-6.htm' }

function annulledUnderZoningStay(l: Lifecycle): Lifecycle {
  if (l.key !== NH_BUILDING_ORDER_APPEAL_KEY) return l
  return {
    ...l,
    transitions: l.transitions.map((t) =>
      t.purpose === 'overturn' ? { ...t, citation: ZONING_STAY } : t,
    ),
  }
}

function nhWithTwinCitingTheZoningStay(): StatePack {
  const nh = packById('nh')
  return {
    ...nh,
    manifest: {
      ...nh.manifest,
      lifecycles: (nh.manifest.lifecycles ?? []).map(annulledUnderZoningStay),
    },
  }
}

let handle: TestDb
let store: ObjectStore

beforeEach(async () => {
  setActivePackForTest(nhWithTwinCitingTheZoningStay())
  handle = await makeTestDb()
  store = (await makeTestStore()).store
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the board a New Hampshire building code appeal goes to', () => {
  it('is named by the route, whatever the annulment cites', async () => {
    const world = await setupEnforcementWorld(handle.db)
    const order = await issuedOrder(handle.db, store, world, { provisionKind: 'building_code' })
    must(
      await recordEnforcementAppeal(
        handle.db,
        world.staff,
        {
          caseId: order.caseId,
          targetKind: 'order',
          targetId: order.orderId,
          filedOn: '2027-03-05',
          appellantName: 'Pat Doe',
        },
        signal,
        at('2027-03-05'),
      ),
      'appeal',
    )
    const stay = await stayFor(handle.db, order.caseId, '2027-03-06' as CivilDate, signal)
    expect(stayBanner(stay, '2027-03-05' as CivilDate, null)).toBe(
      'Enforcement stayed by appeal to the building code board of appeals filed March 5, 2027 (RSA 676:6).',
    )
    const detail = must(
      await loadCaseDetail(handle.db, world.staff, order.caseId, '2027-03-06' as CivilDate, signal),
      'detail',
    )
    const now = planCaseWork(detail, { abilities: EVERY_CASE_ABILITY, responsible: null }).now
    expect(now?.task).toBe('Wait for the building code board of appeals decision')
  })
})
