import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parcelAreas } from '@/db/schema'
import { NOT_ALLOWED_IN_AREA_COPY } from '@/features/areas/areaCopy'
import { typesAllowedOnParcel } from '@/features/areas/intakeArea'
import { parcelAreaOn } from '@/features/areas/parcelAreas'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { sweepLifecycleOutcomes } from '@/features/lifecycle/runner/sweep'
import { setActivePackForTest } from '@/features/packs/registry'
import { listPortalTypes } from '@/features/portal/drafts'
import { at } from '@/test/applicationMoveWorld'
import {
  type AreaWorld,
  ATTESTATION,
  areaOf,
  BUILDING_TYPE,
  clockOf,
  draftOn,
  FORM_VALUES,
  PLAT_TYPE,
  RELEASE_TYPE,
  setupAreaWorld,
} from '@/test/areaWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_ETJ, XX_PLAT_DECISION, XX_UNINCORPORATED } from '@/test/packs/xx/areas'
import { postAction, submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (day: string) => day as CivilDate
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

async function assignArea(parcelId: string, areaKind: string, validFrom: string, actor?: Actor) {
  const { assignAreaAction } = await import('@/app/(staff)/staff/settings/areas/actions')
  return await postAction(
    handle.db,
    actor ?? world.admin,
    assignAreaAction,
    { parcelId, areaKind, validFrom },
    at(validFrom),
  )
}

async function submit(typeKey: string, day: string) {
  const applicationId = await draftOn(handle.db, world, typeKey, day)
  const { submitApplicationAction } = await import(
    '@/app/(public)/portal/applications/[applicationId]/actions'
  )
  const result = await postAction(
    handle.db,
    world.applicant,
    submitApplicationAction,
    { applicationId, ...FORM_VALUES, attest: 'true', attestationSha256: ATTESTATION },
    at(day),
  )
  return { applicationId, result }
}

async function filed(typeKey: string, day: string): Promise<string> {
  const { applicationId, result } = await submit(typeKey, day)
  expect(result).toMatchObject({ ok: true })
  return applicationId
}

async function pickerClassifications(parcelId: string, day: string): Promise<string[]> {
  const types = await listPortalTypes(handle.db, signal)
  const allowed = await typesAllowedOnParcel(handle.db, parcelId, types, d(day))
  return allowed.map((t) => t.classification ?? '').sort()
}

describe('jurisdiction areas (Tex. Loc. Gov. Code §212.003, §242.001, §42.105)', () => {
  it('refuses a building permit on an ETJ parcel and accepts a plat', async () => {
    expect(await assignArea(world.etjParcel, XX_ETJ, '2027-01-01')).toMatchObject({ ok: true })
    expect((await submit(BUILDING_TYPE, '2027-03-01')).result).toEqual({
      ok: false,
      error: NOT_ALLOWED_IN_AREA_COPY,
    })
    expect((await submit(PLAT_TYPE, '2027-03-01')).result).toMatchObject({ ok: true })
  })

  it('offers only the allowed types on an ETJ parcel', async () => {
    await assignArea(world.etjParcel, XX_ETJ, '2027-01-01')
    expect(await pickerClassifications(world.etjParcel, '2027-03-01')).toEqual([
      'xx.etj_release',
      'xx.plat',
    ])
    expect(await pickerClassifications(world.plainParcel, '2027-03-01')).toContain(
      'xx.building_permit',
    )
  })

  it('pins the area at filing and keeps it after the parcel is released', async () => {
    await assignArea(world.etjParcel, XX_ETJ, '2027-01-01')
    const plat = await filed(PLAT_TYPE, '2027-03-01')
    const release = await filed(RELEASE_TYPE, '2027-03-01')
    const granted = await submitPanelForm(
      handle.db,
      world.staff,
      ref(release),
      'grant',
      { acted_on: '2027-04-15' },
      at('2027-04-15'),
    )
    expect(granted).toMatchObject({ ok: true })
    expect(await areaOf(handle.db, plat)).toBe(XX_ETJ)
    expect(await parcelAreaOn(handle.db, world.etjParcel, d('2027-04-14'))).toBe(XX_ETJ)
    expect(await parcelAreaOn(handle.db, world.etjParcel, d('2027-04-16'))).toBe(XX_UNINCORPORATED)
  })

  it('reads the area in a clock length case', async () => {
    await assignArea(world.etjParcel, XX_ETJ, '2027-03-10')
    const before = await filed(PLAT_TYPE, '2027-03-01')
    const after = await filed(PLAT_TYPE, '2027-03-15')
    expect(await clockOf(handle.db, before, XX_PLAT_DECISION)).toMatchObject({ lengthValue: 60 })
    expect(await clockOf(handle.db, after, XX_PLAT_DECISION)).toMatchObject({ lengthValue: 30 })
  })

  it('treats a parcel with no row as the default area', async () =>
    expect(await parcelAreaOn(handle.db, world.plainParcel, d('2027-03-01'))).toBe('xx.city'))

  it('releases the parcel by law when the town does not act in time', async () => {
    await assignArea(world.etjParcel, XX_ETJ, '2027-01-01')
    await filed(RELEASE_TYPE, '2027-03-01')
    const swept = await handle.db.transaction((tx) =>
      sweepLifecycleOutcomes(tx, d('2027-04-20'), signal, at('2027-04-20')),
    )
    expect(swept.fired).toHaveLength(1)
    expect(await parcelAreaOn(handle.db, world.etjParcel, d('2027-04-14'))).toBe(XX_ETJ)
    expect(await parcelAreaOn(handle.db, world.etjParcel, d('2027-04-15'))).toBe(XX_UNINCORPORATED)
    const rows = await handle.db
      .select()
      .from(parcelAreas)
      .where(eq(parcelAreas.parcelId, world.etjParcel))
    expect(rows.find((r) => r.areaKind === XX_UNINCORPORATED)?.setByTransitionId).not.toBeNull()
  })
})
