import '@/test/panelForm'
import { ME_PACK } from '@packs/me'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  recordAppealAction,
  resolveAppealAction,
} from '@/app/(staff)/staff/applications/[applicationId]/buildingActions'
import { loadApplicationContext } from '@/features/applications/context'
import { attestationHash, submitApplication } from '@/features/applications/submitApplication'
import type { Actor } from '@/features/auth/actor'
import { adoptStarter } from '@/features/config/adoptStarter'
import { fileDemoDocuments } from '@/features/demo/seedDocuments'
import { loadInspectionView } from '@/features/inspections/inspectionView'
import { bookingRefusal } from '@/features/inspections/permitSuspension'
import { setActivePackForTest } from '@/features/packs/registry'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication, setupPermitWorld } from '@/test/applicationFixtures'
import { applicationMover, at } from '@/test/applicationMoveWorld'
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

const SHORELAND_VALUES = {
  description: 'Deck on the lake side of an existing cottage',
  shoreland_district: 'limited_residential',
  activity: 'new_structure',
  distance_to_high_water_ft: 110,
}

async function issuedShorelandPermit(world: AppLifecycleWorld): Promise<string> {
  const { applicationId } = await makeApplication(handle.db, world, {}, at('2027-06-10'), 'SLZ')
  const filing = { applicationId, to: 'submitted' as const, values: SHORELAND_VALUES }
  await fileDemoDocuments(handle.db, world.applicant, filing, signal)
  const app = await loadApplicationContext(handle.db, applicationId, signal)
  const filed = await submitApplication(
    handle.db,
    world.applicant,
    {
      applicationId,
      values: SHORELAND_VALUES,
      attestation: { statementSha256: attestationHash(app?.typeBody.attestationText ?? '') },
    },
    signal,
    at('2027-06-10'),
  )
  expect(filed, JSON.stringify(filed)).toMatchObject({ ok: true })
  const mover = applicationMover(handle.db, world)
  const steps = [
    { purpose: 'complete', on: '2027-06-12' },
    { purpose: 'decide', on: '2027-06-15', outcome: 'approved' },
    { purpose: 'issue', on: '2027-06-20' },
  ] as const
  for (const { on, ...request } of steps) {
    const moved = await mover.move(applicationId, world.staff, request, on)
    expect(moved, JSON.stringify(moved)).toMatchObject({ ok: true })
  }
  return applicationId
}

describe('an open appeal on a Maine permit, which no appeal suspends', () => {
  it('refuses inspection booking until the appeal is resolved', async () => {
    const world = await setupPermitWorld(handle.db)
    setActivePackForTest(ME_PACK)
    const adopted = await adoptStarter(handle.db, world.admin, 'me.starter.shoreland', signal)
    expect(adopted.ok).toBe(true)
    const inspector = await staffWith(handle.db, ['inspector'])
    const id = await issuedShorelandPermit({
      ...world,
      pbTypeKey: '',
      zbaTypeKey: '',
      reviewPanelId: '',
    })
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
