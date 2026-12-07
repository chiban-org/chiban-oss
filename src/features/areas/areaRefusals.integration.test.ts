import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { NOT_ALLOWED_IN_AREA_COPY } from '@/features/areas/areaCopy'
import { parcelAreaOn } from '@/features/areas/parcelAreas'
import { startCounterIntake } from '@/features/counter/intake/startIntake'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { setActivePackForTest } from '@/features/packs/registry'
import { at } from '@/test/applicationMoveWorld'
import {
  type AreaWorld,
  areaOf,
  BUILDING_TYPE,
  draftOn,
  FORM_VALUES,
  PLAT_TYPE,
  setupAreaWorld,
} from '@/test/areaWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_ETJ } from '@/test/packs/xx/areas'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const ref = (id: string): CaseRef => ({ kind: 'application', id })

let handle: TestDb
let world: AreaWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAreaWorld(handle.db)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function assignArea(entries: Record<string, string>, actor = world.admin) {
  const { assignAreaAction } = await import('@/app/(staff)/staff/settings/areas/actions')
  return await postAction(handle.db, actor, assignAreaAction, entries, at('2027-01-01'))
}

const etjFrom = (validFrom: string) =>
  assignArea({ parcelId: world.etjParcel, areaKind: XX_ETJ, validFrom })

async function startIntake(typeKey: string, day: string) {
  const { startIntakeAction } = await import('@/app/(staff)/staff/counter/intakeActions')
  return await postAction(
    handle.db,
    world.staff,
    startIntakeAction,
    { parcelId: world.etjParcel, applicationTypeKey: typeKey, name: 'Dana Whitlock' },
    at(day),
  )
}

describe('refusing an application outside the area that takes it', () => {
  it('refuses a counter intake for a type the area does not take', async () => {
    await etjFrom('2027-01-01')
    expect(await startIntake(BUILDING_TYPE, '2027-03-01')).toEqual({
      ok: false,
      error: NOT_ALLOWED_IN_AREA_COPY,
    })
  })

  it('refuses a counter submission once the parcel has moved into such an area', async () => {
    const started = await startCounterIntake(
      handle.db,
      world.staff,
      {
        parcelId: world.etjParcel,
        applicationTypeKey: BUILDING_TYPE,
        applicant: { name: 'Dana Whitlock' },
        now: at('2027-02-01'),
      },
      signal,
    )
    if (!started.ok) throw new TypeError(`intake failed: ${started.error}`)
    const { applicationId } = started.value
    await handle.db
      .update(applications)
      .set({ values: FORM_VALUES })
      .where(eq(applications.id, applicationId))
    await etjFrom('2027-02-15')
    const { submitIntakeAction } = await import('@/app/(staff)/staff/counter/intakeActions')
    const submitted = await postAction(
      handle.db,
      world.staff,
      submitIntakeAction,
      { applicationId, signedOnPaper: 'on' },
      at('2027-03-01'),
    )
    expect(submitted).toEqual({ ok: false, error: NOT_ALLOWED_IN_AREA_COPY })
    expect(await areaOf(handle.db, applicationId)).toBeNull()
  })

  it('gives the counter issue path the same wording', async () => {
    const { copyFor } = await import('@/app/(staff)/staff/counter/counterGuard')
    expect(copyFor('not_allowed_in_area')).toBe(NOT_ALLOWED_IN_AREA_COPY)
  })
})

describe('assigning an area from the settings page', () => {
  it('refuses a day on or before the current assignment', async () => {
    await etjFrom('2027-02-01')
    expect(await etjFrom('2027-02-01')).toMatchObject({
      ok: false,
      fieldErrors: { validFrom: expect.stringContaining('Choose a later day') },
    })
    expect(await parcelAreaOn(handle.db, world.etjParcel, '2027-01-31' as CivilDate)).toBe(
      'xx.city',
    )
  })

  it('refuses an area the pack does not declare', async () =>
    expect(
      await assignArea({
        parcelId: world.etjParcel,
        areaKind: 'xx.nowhere',
        validFrom: '2027-02-01',
      }),
    ).toMatchObject({ ok: false, fieldErrors: { areaKind: 'Choose an area.' } }))

  it('refuses staff who cannot change settings', async () =>
    expect(
      await assignArea(
        { parcelId: world.etjParcel, areaKind: XX_ETJ, validFrom: '2027-02-01' },
        world.staff,
      ),
    ).toMatchObject({ ok: false }))
})

describe('the parcelArea fact', () => {
  it('reads the parcel area for a draft', async () => {
    await etjFrom('2026-01-01')
    const draft = await draftOn(handle.db, world, PLAT_TYPE, '2026-02-01')
    expect((await loadFactContext(handle.db, ref(draft), signal)).area).toBe(XX_ETJ)
  })
})
