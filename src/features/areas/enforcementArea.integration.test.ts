import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { enforcementCases } from '@/db/schema'
import { openEnforcementCase } from '@/features/enforcement/cases'
import { setActivePackForTest } from '@/features/packs/registry'
import { at } from '@/test/applicationMoveWorld'
import { type AreaWorld, setupAreaWorld } from '@/test/areaWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_CITY, XX_ETJ } from '@/test/packs/xx/areas'
import { postAction } from '@/test/panelForm'

const signal = new AbortController().signal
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

async function etjFrom(validFrom: string): Promise<void> {
  const { assignAreaAction } = await import('@/app/(staff)/staff/settings/areas/actions')
  expect(
    await postAction(
      handle.db,
      world.admin,
      assignAreaAction,
      { parcelId: world.etjParcel, areaKind: XX_ETJ, validFrom },
      at('2027-01-01'),
    ),
  ).toMatchObject({ ok: true })
}

async function openOn(parcelId: string | undefined, on: string) {
  return await openEnforcementCase(
    handle.db,
    world.staff,
    { locationText: '9 Ridge Rd', ...(parcelId === undefined ? {} : { parcelId }) },
    signal,
    at(on),
  )
}

async function pinnedArea(caseId: string): Promise<string | null | undefined> {
  const [row] = await handle.db
    .select({ areaKey: enforcementCases.areaKey })
    .from(enforcementCases)
    .where(eq(enforcementCases.id, caseId))
  return row?.areaKey
}

describe('an enforcement case and the area of its parcel', () => {
  it('refuses a case on a parcel whose area takes no enforcement cases', async () => {
    await etjFrom('2027-01-01')
    expect(await openOn(world.etjParcel, '2027-03-01')).toEqual({
      ok: false,
      error: 'not_allowed_in_area',
    })
    expect(await handle.db.select().from(enforcementCases)).toEqual([])
  })

  it('opens a case in an area that takes enforcement cases and pins the area', async () => {
    const opened = await openOn(world.etjParcel, '2027-03-01')
    if (!opened.ok) throw new TypeError(opened.error)
    expect(await pinnedArea(opened.value.caseId)).toBe(XX_CITY)
  })

  it('opens a case with no parcel without judging an area', async () => {
    await etjFrom('2027-01-01')
    const opened = await openOn(undefined, '2027-03-01')
    if (!opened.ok) throw new TypeError(opened.error)
    expect(await pinnedArea(opened.value.caseId)).toBeNull()
  })
})
