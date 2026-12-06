import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_ABANDON_FIRST, XX_SWITCHED_WITHDRAWAL_FIRST } from '@/test/packs/xx/applicantClosures'
import { postAction } from '@/test/panelForm'

let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function withdrawThroughPortal(pack: StatePack) {
  world = await setupAppLifecycleWorld(handle.db, pack)
  const { applicationId } = await makeApplication(
    handle.db,
    world,
    { state: 'submitted' },
    at('2027-03-02'),
    'BP',
  )
  const [row] = await handle.db
    .select({ rowVersion: applications.rowVersion })
    .from(applications)
    .where(eq(applications.id, applicationId))
  const { withdrawApplicationAction } = await import(
    '@/app/(public)/portal/applications/[applicationId]/endingActions'
  )
  const sent = await postAction(
    handle.db,
    world.applicant,
    withdrawApplicationAction,
    { applicationId, expectedRowVersion: String(row?.rowVersion ?? 0) },
    at('2027-03-09'),
  )
  const last = (await caseTransitionsFor(handle.db, { kind: 'application', id: applicationId })).at(
    -1,
  )
  return { sent, transitionKey: last?.transitionKey }
}

describe('withdrawing a pinned application from the portal', () => {
  it('records the declared withdrawal, not another applicant closure listed first', async () => {
    expect(await withdrawThroughPortal(XX_ABANDON_FIRST)).toEqual({
      sent: expect.objectContaining({ ok: true }),
      transitionKey: 'withdraw_by_applicant',
    })
  })

  it('skips an applicant closure whose switch is off on a lifecycle that declares no withdrawal', async () => {
    expect(await withdrawThroughPortal(XX_SWITCHED_WITHDRAWAL_FIRST)).toEqual({
      sent: expect.objectContaining({ ok: true }),
      transitionKey: 'withdraw_by_applicant',
    })
  })
})
