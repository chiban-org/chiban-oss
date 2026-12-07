import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applicationChipStatus } from '@/features/applications/chipStatus'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { PackManifestSchema } from '@/features/packs/schema'
import { applicantStatus } from '@/features/portal/applicantStatus'
import { loadPortalHome } from '@/features/portal/homeView'
import { getPortalApplicationView } from '@/features/portal/portalView'
import { listWorkQueue } from '@/features/queue/workQueue'
import { makeTestDb, type TestDb } from '@/test/db'
import { setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import { endedBy, SHARED_CLOSE_ENDINGS, SHARED_CLOSE_PACK } from '@/test/packs/xx/sharedClose'

const signal = new AbortController().signal
const NOW = new Date('2027-03-10T17:00:00Z')

let handle: TestDb
let world: LifecycleWorld
const cases = new Map<string, CaseRef>()

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db, SHARED_CLOSE_PACK)
  for (const key of SHARED_CLOSE_ENDINGS) cases.set(key, await endedBy(handle.db, world, key))
})

afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function idOf(key: string): string {
  const ref = cases.get(key)
  if (ref === undefined) throw new AppError(ErrorIds.DB_INVARIANT, `no case ended by ${key}`)
  return ref.id
}

async function queueOf(state: 'withdrawn' | 'expired'): Promise<string[]> {
  const page = await listWorkQueue(
    handle.db,
    world.staff,
    { filters: { states: [state] }, limit: 50 },
    signal,
    NOW,
  )
  return page.rows.map((r) => r.applicationId).sort()
}

async function portalOf(key: string) {
  const view = await getPortalApplicationView(handle.db, world.staff, idOf(key), signal, NOW)
  if (!view.ok) throw new AppError(ErrorIds.DB_INVARIANT, `no portal view for ${key}`)
  const { sentence } = applicantStatus({
    stage: view.value.stage,
    board: false,
    dueCents: 0,
    missingDocuments: [],
    decisionDue: null,
    decisionLate: false,
    canRequestInspection: false,
  })
  return { sentence, chip: applicationChipStatus(view.value.status) }
}

describe('a lifecycle that sends a withdrawal, an expiry and a plain close to one state', () => {
  it('is a valid pack', () => {
    expect(PackManifestSchema.safeParse(SHARED_CLOSE_PACK.manifest).success).toBe(true)
  })

  it('lists each case under the tab of the move it recorded', async () => {
    expect(await queueOf('expired')).toEqual([idOf('expire_open')])
    expect(await queueOf('withdrawn')).toEqual([idOf('withdraw'), idOf('retire')].sort())
  })

  it('tells the applicant and colours the chip by the move the case recorded', async () => {
    expect(await portalOf('withdraw')).toEqual({ sentence: 'Withdrawn.', chip: 'neutral' })
    expect(await portalOf('expire_open')).toEqual({ sentence: 'Expired.', chip: 'failed' })
    expect(await portalOf('retire')).toEqual({ sentence: 'Withdrawn.', chip: 'neutral' })
  })

  it('reads the staff view stage by the move the case recorded', async () => {
    const entered = async (key: string) =>
      (await getStaffApplicationView(handle.db, world.staff, idOf(key), NOW, signal))?.stage.entered
    expect([
      await entered('withdraw'),
      await entered('expire_open'),
      await entered('retire'),
    ]).toEqual(['withdraw', 'expire', null])
  })

  it('colours the applicant home chip by the move each case recorded', async () => {
    const home = await loadPortalHome(handle.db, world.applicant, signal)
    const chip = (key: string) => {
      const row = home.find((r) => r.id === idOf(key))
      return row === undefined ? null : applicationChipStatus(row.status)
    }
    expect([chip('withdraw'), chip('expire_open'), chip('retire')]).toEqual([
      'neutral',
      'failed',
      'neutral',
    ])
  })
})
