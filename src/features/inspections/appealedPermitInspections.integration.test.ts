import '@/test/panelForm'
import { ME_PACK } from '@packs/me'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  recordAppealAction,
  resolveAppealAction,
} from '@/app/(staff)/staff/applications/[applicationId]/buildingActions'
import type { Actor } from '@/features/auth/actor'
import { adoptStarter } from '@/features/config/adoptStarter'
import { loadInspectionView } from '@/features/inspections/inspectionView'
import { bookingRefusal } from '@/features/inspections/permitSuspension'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication, setupPermitWorld } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { INSPECTION_NOW, scheduledInspection } from '@/test/inspectionFixtures'
import {
  appealCasesOf,
  issuanceSteps,
  issuedPermitOn,
  setupIssuanceWorld,
} from '@/test/issuanceAppealWorld'
import { XX_APPEAL_CASES } from '@/test/packs/xx/appealLifecycles'
import { postAction } from '@/test/panelForm'
import { staffWith } from '@/test/staffUsers'

const signal = new AbortController().signal
let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const refusal = (applicationId: string) =>
  bookingRefusal(handle.db, applicationId, 'active', signal)

async function viewSuspended(inspector: Actor, inspectionId: string) {
  const view = await loadInspectionView(handle.db, inspector, inspectionId, signal, INSPECTION_NOW)
  return view.ok ? view.value.suspended : null
}

describe('an open appeal on a Maine permit, which no appeal suspends', () => {
  it('refuses inspection booking until the appeal is resolved', async () => {
    const world = await setupPermitWorld(handle.db)
    setActivePackForTest(ME_PACK)
    const adopted = await adoptStarter(handle.db, world.admin, 'me.starter.shoreland', signal)
    expect(adopted.ok).toBe(true)
    const inspector = await staffWith(handle.db, ['inspector'])
    const permit = await makeApplication(
      handle.db,
      world,
      { state: 'issued', issuedOn: '2027-06-20' },
      INSPECTION_NOW,
      'SLZ',
    )
    const id = permit.applicationId
    const inspection = await scheduledInspection(handle.db, inspector, id, 'start_of_work')
    const filed = { applicationId: id, filedOn: '2027-06-25', appellantName: 'A. Neighbour' }
    expect(
      await postAction(handle.db, world.staff, recordAppealAction, filed, INSPECTION_NOW),
    ).toMatchObject({ ok: true })
    expect(await refusal(id)).toBe('permit_suspended')
    expect(await viewSuspended(inspector, inspection)).toBe(true)
    const resolved = { applicationId: id, resolvedOn: '2027-06-28', outcome: 'permit_upheld' }
    expect(
      await postAction(handle.db, world.staff, resolveAppealAction, resolved, INSPECTION_NOW),
    ).toMatchObject({ ok: true })
    expect(await refusal(id)).toBeNull()
    expect(await viewSuspended(inspector, inspection)).toBe(false)
  })
})

describe('an open issuance appeal case on a permit no hold suspends', () => {
  it('refuses inspection booking while the appeal case is open and allows it once upheld', async () => {
    const world = await setupIssuanceWorld(handle.db, XX_APPEAL_CASES, ['xx.bp.decision'])
    const permit = await issuedPermitOn(handle.db, world)
    const steps = issuanceSteps(handle.db, world)
    expect(await steps.recordAppealForm(permit, '2027-04-01')).toMatchObject({ ok: true })
    expect((await appealCasesOf(handle.db, permit)).map((a) => a.lifecycleKey)).toEqual([
      'xx.board_appeal',
    ])
    expect(await refusal(permit)).toBe('permit_suspended')
    const upheld = { resolvedOn: '2027-04-21', outcome: 'permit_upheld' as const }
    expect(await steps.resolveAppealForm(permit, upheld, at('2027-04-21'))).toMatchObject({
      ok: true,
    })
    expect(await refusal(permit)).toBeNull()
  })
})
