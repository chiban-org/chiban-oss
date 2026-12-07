import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { loadBoardPanel } from '@/features/boards/panelData'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { getPortalApplicationView } from '@/features/portal/portalView'
import { makeTestDb, type TestDb } from '@/test/db'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import { type LifecycleWorld, openSiteReview } from '@/test/lifecycleFixtures'

const signal = new AbortController().signal
const NOW = new Date('2027-04-14T15:00:00Z')

let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db)
  ref = await openHookCase(handle.db, world, '2027-04-01')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a runner case on the readers the suite drivers call', () => {
  it('renders the staff view with the lifecycle targets of its moves', async () => {
    const view = await getStaffApplicationView(handle.db, world.staff, ref.id, NOW, signal)
    expect(view).toMatchObject({
      nextTransitions: ['granted', 'refused', 'withdrawn'],
      state: 'open',
      status: { label: 'Open', category: 'open' },
    })
  })

  it('gives the portal label of a runner case', async () => {
    const view = await getPortalApplicationView(handle.db, world.applicant, ref.id, signal, NOW)
    expect(view.ok && view.value.stateLabel).toBe('Under review')
  })

  it('loads the board panel', async () => {
    const review = await openSiteReview(handle.db, world, '2027-04-01')
    const panel = await loadBoardPanel(handle.db, world.staff, review.id, signal)
    expect(panel).toMatchObject({ state: 'lodged', stage: { category: 'intake', draft: false } })
  })
})
