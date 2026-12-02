import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { citations } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import { refuseField } from '@/server/formInput'
import {
  CITATION_NOW,
  type CitationWorld,
  caseWithFinding,
  citationWorld,
} from '@/test/citationFixtures'
import { XX_CITATION } from '@/test/packs/xx/citation'
import { actionHarness } from '@/test/testHarness/actions'

vi.mock('@/db/client', () => import('@/test/testHarness/actions/mocks/dbClient'))
vi.mock('next/cache', () => import('@/test/testHarness/actions/mocks/nextCache'))
vi.mock('next/headers', () => import('@/test/testHarness/actions/mocks/nextHeaders'))
vi.mock('next/navigation', () => import('@/test/testHarness/actions/mocks/nextNavigation'))
vi.mock('@/server/getActor', () => import('@/test/testHarness/actions/mocks/getActor'))
vi.mock(
  '@/features/storage/objectStore',
  () => import('@/test/testHarness/actions/mocks/objectStore'),
)

const actions = await import('./citationActions')

const h = actionHarness()
h.useObjectStore()
let world: CitationWorld
let caseId = ''
let findingId = ''

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: CITATION_NOW })
  setActivePackForTest(XX_CITATION)
  world = await citationWorld(h.db)
  ;({ caseId, findingId } = await caseWithFinding(h.db, world))
})
afterAll(() => {
  setActivePackForTest(null)
  vi.useRealTimers()
})

function body(overrides: Record<string, string> = {}) {
  return {
    caseId,
    findingId,
    fineEntryId: world.entryId,
    issuedOn: '2027-03-05',
    issuedAt: '14:00',
    violatorName: 'Robin Renter',
    violatorAddress: '14 Birch Lane, Vellmora',
    offenseOn: '2027-03-04',
    offenseAt: '09:30',
    facts: 'Cars were parked in the front yard.',
    serviceMethod: 'personal',
    deliveredToName: 'Dana Clerk',
    deliveredOn: '2027-03-05',
    ...overrides,
  }
}

describe('the citation issue form', () => {
  it('asks for confirmation that the violator was away when served on an adult', async () => {
    h.signIn(world.staff)
    expect(
      await actions.issueCitationAction(h.form(body({ serviceMethod: 'adult_on_premises' }))),
    ).toEqual(refuseField('violatorAbsent', 'Confirm the violator was not on the premises.'))
  })

  it('creates the citation from a valid body', async () => {
    h.signIn(world.staff)
    const result = await actions.issueCitationAction(h.form(body()))
    expect(result).toMatchObject({ ok: true, message: 'Citation CT-2027-0001 issued.' })
    const rows = await h.db.select().from(citations).where(eq(citations.caseId, caseId))
    expect(rows.map((r) => [r.number, r.issuedAtMinute, r.offenseAtMinute])).toEqual([
      ['CT-2027-0001', 840, 570],
    ])
  })

  it('explains a second open citation on the same finding', async () => {
    h.signIn(world.staff)
    expect(await actions.issueCitationAction(h.form(body()))).toEqual({
      ok: false,
      error: 'That finding already has an open citation.',
    })
  })
})

describe('the citation response form', () => {
  it('records a payment response without claiming the payment is posted', async () => {
    h.signIn(world.staff)
    const [row] = await h.db.select().from(citations).where(eq(citations.caseId, caseId))
    const result = await actions.citationResponseAction(
      h.form({ citationId: row?.id ?? '', kind: 'paid', receivedOn: '2027-03-05' }),
    )
    expect(result).toEqual({
      ok: true,
      message: 'Recorded as paid. Now record the payment against the citation fine.',
    })
  })
})
