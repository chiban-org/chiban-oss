import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { PROBLEM_COPY } from '@/features/lifecycle/vocabulary/caseFacts/index'
import { setActivePackForTest } from '@/features/packs/registry'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_ETJ } from '@/test/packs/xx/areas'
import {
  downZoningCase,
  setupConsentWorld,
  withSecondParcel,
} from '@/test/packs/xx/vocabulary/caseFactsConsentWorld'
import { postAction, submitPanelForm } from '@/test/panelForm'

const signal = new AbortController().signal
let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupConsentWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function blockedBy(target: CaseRef, transitionKey: string): Promise<string[]> {
  const blocked = await blockedMoves(handle.db, target, world.staff, signal, at('2027-03-20'))
  return blocked.find((b) => b.transitionKey === transitionKey)?.reasons ?? []
}

async function consent(target: CaseRef, parcelId: string, day: string, consented: boolean) {
  return await submitPanelForm(
    handle.db,
    world.staff,
    target,
    'record_consent',
    {
      consented_on: day,
      parcel_id: parcelId,
      owner_name: 'Record owner',
      ...(consented ? { consented: 'true' } : {}),
    },
    at(day),
  )
}

async function elect(target: CaseRef, area: string) {
  return await submitPanelForm(
    handle.db,
    world.staff,
    target,
    'elect_area',
    { elected_on: '2027-03-12', area },
    at('2027-03-12'),
  )
}

async function splitParcel(splitAreas: string) {
  const { assignAreaAction } = await import('@/app/(staff)/staff/settings/areas/actions')
  return await postAction(
    handle.db,
    world.admin,
    assignAreaAction,
    { parcelId: world.parcelId, areaKind: 'xx.city', validFrom: '2027-03-01', splitAreas },
    at('2027-03-01'),
  )
}

describe('owner consent', () => {
  it('lets the down-zoning be adopted only while every parcel owner consents', async () => {
    const target = await downZoningCase(handle.db, world)
    const second = await withSecondParcel(handle.db, world, target)
    const unmet = ['Not yet: the owners of all of the parcels consented.']
    expect(await consent(target, world.parcelId, '2027-03-05', true)).toMatchObject({ ok: true })
    expect(await blockedBy(target, 'adopt')).toEqual(unmet)
    expect(await consent(target, second, '2027-03-06', true)).toMatchObject({ ok: true })
    expect(await blockedBy(target, 'adopt')).toEqual([])
    expect(await consent(target, second, '2027-03-07', false)).toMatchObject({ ok: true })
    expect(await blockedBy(target, 'adopt')).toEqual(unmet)
  })

  it('refuses a consent for a parcel the case does not cover', async () => {
    const target = await downZoningCase(handle.db, world)
    const stray = '6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f'
    expect(await consent(target, stray, '2027-03-05', true)).toEqual({
      ok: false,
      error: PROBLEM_COPY.consent_parcel_not_on_case,
    })
  })
})

async function fieldOf(target: CaseRef, transitionKey: string, key: string) {
  const panel = await loadCasePanel(handle.db, target, world.staff, signal, at('2027-03-12'))
  return panel?.moves
    .find((m) => m.transitionKey === transitionKey)
    ?.fields.find((f) => f.key === key)
}

describe('the choices the panel offers', () => {
  it('offers the case parcels for a consent and the parcel areas for an election', async () => {
    expect(await splitParcel(XX_ETJ)).toMatchObject({ ok: true })
    const target = await downZoningCase(handle.db, world)
    const second = await withSecondParcel(handle.db, world, target)
    const parcel = await fieldOf(target, 'record_consent', 'parcel_id')
    expect(parcel).toMatchObject({ type: 'select', required: true })
    expect(parcel?.options?.map((o) => o.value).sort()).toEqual([world.parcelId, second].sort())
    expect(await fieldOf(target, 'record_consent', 'document_id')).toMatchObject({
      type: 'select',
      required: false,
    })
    expect(await fieldOf(target, 'elect_area', 'area')).toMatchObject({
      type: 'select',
      options: [
        { value: 'xx.city', label: 'City' },
        { value: XX_ETJ, label: 'Extraterritorial jurisdiction' },
      ],
    })
  })
})

describe('the split-parcel area election', () => {
  it('sets the area of a case on a parcel split by the area settings', async () => {
    expect(await splitParcel(XX_ETJ)).toMatchObject({ ok: true })
    const target = await downZoningCase(handle.db, world)
    expect(await blockedBy(target, 'review_as_etj')).not.toEqual([])
    expect(await elect(target, XX_ETJ)).toMatchObject({ ok: true })
    const [row] = await handle.db
      .select({ area: applications.areaKey })
      .from(applications)
      .where(eq(applications.id, target.id))
    expect(row?.area).toBe(XX_ETJ)
    expect(await blockedBy(target, 'review_as_etj')).toEqual([])
  })

  it('refuses an election on a parcel that lies in one area', async () => {
    const target = await downZoningCase(handle.db, world)
    expect(await elect(target, XX_ETJ)).toEqual({
      ok: false,
      error: PROBLEM_COPY.area_not_split,
    })
  })

  it('refuses an election of an area the parcel does not lie in', async () => {
    expect(await splitParcel(XX_ETJ)).toMatchObject({ ok: true })
    const target = await downZoningCase(handle.db, world)
    expect(await elect(target, 'xx.unincorporated')).toEqual({
      ok: false,
      error: PROBLEM_COPY.area_not_on_parcel,
    })
  })
})
