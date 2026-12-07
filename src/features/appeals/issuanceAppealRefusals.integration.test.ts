import '@/test/panelForm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { setActivePackForTest } from '@/features/packs/registry'
import { getParcelHistory } from '@/features/parcels/parcelHistory'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import { errorCopy } from '@/server/actionRunner'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  activeHoldKinds,
  ISSUANCE_BINDINGS,
  issuanceSteps,
  issuedPermitOn,
  permitRow,
  setupIssuanceWorld,
} from '@/test/issuanceAppealWorld'
import { XX_ISSUANCE_HOLD, XX_ISSUANCE_TYPE } from '@/test/packs/xx/issuanceAppealHold'
import { XX_PERMIT_SUSPENSION } from '@/test/packs/xx/suspensionHold'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const NOW = at('2027-12-31')
let handle: TestDb
let world: AppLifecycleWorld
let steps: ReturnType<typeof issuanceSteps>

async function worldWith(bindings: string[] = ISSUANCE_BINDINGS) {
  world = await setupIssuanceWorld(handle.db, XX_ISSUANCE_HOLD, bindings)
  steps = issuanceSteps(handle.db, world)
  return await issuedPermitOn(handle.db, world)
}

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const record = (permit: string, filedOn = '2027-05-01', actor = world.staff) =>
  steps.recordAppealForm(permit, filedOn, NOW, actor)
const resolve = (
  permit: string,
  outcome: 'permit_upheld' | 'permit_revoked',
  resolvedOn = '2027-06-10',
  actor = world.staff,
) => steps.resolveAppealForm(permit, { resolvedOn, outcome }, NOW, actor)

describe('recording an issuance appeal case, as recordAppeal refused and recorded before', () => {
  it('refuses a filing date after today and leaves the permit unheld', async () => {
    const permit = await worldWith()
    expect(await record(permit, '2028-01-01')).toMatchObject({ ok: false })
    expect(await activeHoldKinds(handle.db, permit)).toEqual([])
  })

  it('refuses an appeal on a decided application as not issued', async () => {
    await worldWith()
    const decided = await makeApplication(
      handle.db,
      world,
      { state: 'decided' },
      at('2027-02-15'),
      XX_ISSUANCE_TYPE,
    )
    expect(await record(decided.applicationId)).toEqual({
      ok: false,
      error: errorCopy('not_issued'),
    })
  })

  it('refuses a reviewer', async () => {
    const permit = await worldWith()
    expect(await record(permit, '2027-05-01', world.reviewer)).toMatchObject({ ok: false })
    expect(await activeHoldKinds(handle.db, permit)).toEqual([])
  })

  it('shows the hold label on the public parcel history', async () => {
    const permit = await worldWith()
    await record(permit)
    const history = await getParcelHistory(handle.db, world.parcelId, { kind: 'public' }, signal)
    expect(history.own.map((h) => h.status.label)).toEqual(['Suspended'])
  })

  it('records an appeal dated before an earlier appeal was resolved', async () => {
    const permit = await worldWith()
    expect(await record(permit)).toMatchObject({ ok: true })
    expect(await resolve(permit, 'permit_upheld')).toMatchObject({ ok: true })
    expect(await record(permit, '2027-05-15')).toMatchObject({ ok: true })
    expect(await activeHoldKinds(handle.db, permit)).toEqual([XX_PERMIT_SUSPENSION])
  })

  it('never lets the daily job expire a held permit', async () => {
    const permit = await worldWith()
    await record(permit)
    await runJob(handle.db, clocksDailyJob, { today: '2029-01-01' as CivilDate }, signal)
    expect(await permitRow(handle.db, permit)).toMatchObject({ stateCategory: 'active' })
    expect(await activeHoldKinds(handle.db, permit)).toEqual([XX_PERMIT_SUSPENSION])
  })

  it('records but does not hold a permit whose type does not bind the suspension', async () => {
    const permit = await worldWith(['xx.bp.decision', 'xx.bp.validity'])
    expect(await record(permit)).toMatchObject({ ok: true })
    expect(await activeHoldKinds(handle.db, permit)).toEqual([])
    expect(await resolve(permit, 'permit_upheld')).toMatchObject({ ok: true })
  })
})

describe('resolving an issuance appeal case, as resolveAppeal refused before', () => {
  it('refuses a resolution date after today and keeps the appeal open', async () => {
    const permit = await worldWith()
    await record(permit)
    expect(await resolve(permit, 'permit_upheld', '2028-01-01')).toMatchObject({ ok: false })
    expect(await activeHoldKinds(handle.db, permit)).toEqual([XX_PERMIT_SUSPENSION])
  })

  it('refuses without an open appeal, before filing, or for a reviewer', async () => {
    const permit = await worldWith()
    expect(await resolve(permit, 'permit_upheld')).toEqual({
      ok: false,
      error: errorCopy('no_open_appeal'),
    })
    await record(permit, '2027-05-01')
    expect(await resolve(permit, 'permit_upheld', '2027-04-30')).toMatchObject({
      ok: false,
      error: errorCopy('before_filing'),
    })
    expect(await resolve(permit, 'permit_upheld', '2027-06-10', world.reviewer)).toMatchObject({
      ok: false,
    })
    expect(await activeHoldKinds(handle.db, permit)).toEqual([XX_PERMIT_SUSPENSION])
  })

  it('lists the appeal on the staff page, open and then resolved', async () => {
    const permit = await worldWith()
    await record(permit)
    const lines = async () =>
      (await getStaffApplicationView(handle.db, world.staff, permit, NOW, signal))?.appeals.map(
        (a) => [a.filedOn, a.appellantName, a.resolvedOn, a.outcome],
      )
    expect(await lines()).toEqual([['2027-05-01', 'A. Neighbour', null, null]])
    await resolve(permit, 'permit_upheld')
    expect(await lines()).toEqual([['2027-05-01', 'A. Neighbour', '2027-06-10', 'permit_upheld']])
  })
})
