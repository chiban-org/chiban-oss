import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { submitComplaint } from '@/features/enforcement/complaints'
import { setActivePackForTest } from '@/features/packs/registry'
import { at } from '@/test/applicationMoveWorld'
import { type AreaWorld, setupAreaWorld } from '@/test/areaWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_ETJ } from '@/test/packs/xx/areas'
import { postAction } from '@/test/panelForm'

const state = vi.hoisted((): { db: unknown } => ({ db: null }))

vi.mock('@/db/client', () => ({
  get db() {
    return state.db
  },
}))
vi.mock('@/components/map/LinkedParcelMap', () => ({ LinkedParcelMap: () => <div>map</div> }))
vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ get: () => undefined }),
  headers: () => Promise.resolve(new Headers()),
}))

const { default: PublicParcelPage } = await import('@/app/(public)/parcels/[parcelId]/page')

const signal = new AbortController().signal
const DESCRIPTION = 'A shed went up on the ridge without a permit'
const LOCATION = '9 Ridge Road behind the barn'
let handle: TestDb
let world: AreaWorld
let number = ''

beforeAll(async () => {
  handle = await makeTestDb()
  state.db = handle.db
  world = await setupAreaWorld(handle.db)
  const { assignAreaAction } = await import('@/app/(staff)/staff/settings/areas/actions')
  expect(
    await postAction(
      handle.db,
      world.admin,
      assignAreaAction,
      { parcelId: world.etjParcel, areaKind: XX_ETJ, validFrom: '2027-01-01' },
      at('2027-01-01'),
    ),
  ).toMatchObject({ ok: true })
  const recorded = await submitComplaint(
    handle.db,
    null,
    {
      channel: 'public_named',
      locationText: LOCATION,
      description: DESCRIPTION,
      parcelId: world.etjParcel,
      name: 'Dana Whitlock',
    },
    { signal, now: at('2027-03-01') },
  )
  if (!recorded.ok) throw new AppError(ErrorIds.DB_INVARIANT, recorded.error)
  expect(recorded.value.heldComplaintId).not.toBeNull()
  number = recorded.value.number
})
afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a complaint held for staff', () => {
  it('does not appear on the public page of its parcel', async () => {
    const html = renderToStaticMarkup(
      await PublicParcelPage({ params: Promise.resolve({ parcelId: world.etjParcel }) }),
    )
    expect(html).toContain('009004000000')
    expect(html).not.toContain(DESCRIPTION)
    expect(html).not.toContain(LOCATION)
    expect(html).not.toContain(number)
    expect(html).not.toContain('Dana Whitlock')
  })
})
