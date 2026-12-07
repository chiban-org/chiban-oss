import { KY_PACK } from '@packs/ky'
import { ME_PACK } from '@packs/me'
import { NH_PACK } from '@packs/nh'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { adoptStarter } from '@/features/config/adoptStarter'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { postAction, submitPanelForm } from '@/test/panelForm'

const signal = new AbortController().signal
const RECEIVED = '2027-03-01'
const DECIDED = '2027-03-08'
const ENDED = '2027-03-09'

let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const PERMITS: { name: string; pack: StatePack; starter: string | null }[] = [
  { name: 'a New Hampshire building permit', pack: NH_PACK, starter: null },
  {
    name: 'a Maine internal plumbing permit',
    pack: ME_PACK,
    starter: 'me.starter.internal_plumbing',
  },
  { name: 'a Kentucky building permit', pack: KY_PACK, starter: 'ky.starter.building_commercial' },
]

async function typeKeyFor(pack: StatePack, starterId: string | null): Promise<string> {
  setActivePackForTest(pack)
  if (starterId === null) return 'BP'
  const starter = pack.starters.find((s) => s.id === starterId)
  const adopted = await adoptStarter(handle.db, world.admin, starterId, signal)
  expect(adopted.ok ? 'ok' : adopted.error).toBe('ok')
  return starter?.applicationType.key ?? ''
}

async function permitIn(state: string, typeKey: string): Promise<string> {
  const made = await makeApplication(
    handle.db,
    world,
    { state, receivedDate: RECEIVED, ...(state === 'decided' ? { decidedOn: DECIDED } : {}) },
    at(RECEIVED),
    typeKey,
  )
  return made.applicationId
}

async function rowOf(applicationId: string) {
  const [row] = await handle.db
    .select({ state: applications.state, rowVersion: applications.rowVersion })
    .from(applications)
    .where(eq(applications.id, applicationId))
  return row
}

async function withdrawnByApplicant(applicationId: string) {
  const { withdrawApplicationAction } = await import(
    '@/app/(public)/portal/applications/[applicationId]/endingActions'
  )
  return await postAction(
    handle.db,
    world.applicant,
    withdrawApplicationAction,
    { applicationId, expectedRowVersion: String((await rowOf(applicationId))?.rowVersion ?? 0) },
    at(ENDED),
  )
}

describe.each(PERMITS)('withdrawing $name from the portal, as on core states', (permit) => {
  it('refuses the applicant once the permit is decided', async () => {
    const applicationId = await permitIn('decided', await typeKeyFor(permit.pack, permit.starter))
    expect(await withdrawnByApplicant(applicationId)).toMatchObject({ ok: false })
    expect((await rowOf(applicationId))?.state).toBe('decided')
  })

  it('lets the applicant withdraw while the permit is under review', async () => {
    const applicationId = await permitIn(
      'under_review',
      await typeKeyFor(permit.pack, permit.starter),
    )
    expect(await withdrawnByApplicant(applicationId)).toMatchObject({ ok: true })
    expect((await rowOf(applicationId))?.state).toBe('withdrawn')
  })

  it('lets staff withdraw a decided permit through the panel', async () => {
    const applicationId = await permitIn('decided', await typeKeyFor(permit.pack, permit.starter))
    const withdrawn = await submitPanelForm(
      handle.db,
      world.admin,
      { kind: 'application', id: applicationId },
      'withdraw',
      {},
      at(ENDED),
    )
    expect(withdrawn).toMatchObject({ ok: true })
    expect((await rowOf(applicationId))?.state).toBe('withdrawn')
  })
})
