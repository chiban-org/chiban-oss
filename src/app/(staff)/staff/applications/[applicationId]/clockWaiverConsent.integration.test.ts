import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { clockAdjustments, clocks } from '@/db/schema'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { setActivePackForTest } from '@/features/packs/registry'
import { refuseField } from '@/server/formInput'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { applicationDocument, clockIdOf, completedMapAmendment } from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { actionHarness } from '@/test/testHarness/actions'

vi.mock('@/db/client', () => import('@/test/testHarness/actions/mocks/dbClient'))
vi.mock('next/cache', () => import('@/test/testHarness/actions/mocks/nextCache'))
vi.mock('next/headers', () => import('@/test/testHarness/actions/mocks/nextHeaders'))
vi.mock('next/navigation', () => import('@/test/testHarness/actions/mocks/nextNavigation'))
vi.mock('@/server/getActor', () => import('@/test/testHarness/actions/mocks/getActor'))

const { adjustClockAction } = await import('./clockFeeActions')

const h = actionHarness()
let world: MapAmendmentWorld

beforeAll(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  world = await setupMapAmendmentWorld(h.db)
})
afterAll(() => setActivePackForTest(null))

async function commissionClock(): Promise<{ app: string; clockId: string }> {
  const app = await completedMapAmendment(h.db, world)
  return { app, clockId: await clockIdOf(h.db, app, 'xx.ma.commission') }
}

describe('waiving a clock that needs the applicant written consent', () => {
  it('asks for the consent document beside its field', async () => {
    h.signIn(await h.actorFor('staff'))
    const { clockId } = await commissionClock()
    const result = await adjustClockAction(
      h.form({ clockId, kind: 'waiver', reason: 'Applicant asked', applicantConsent: 'on' }),
    )
    expect(result).toEqual(
      refuseField(
        'evidenceDocumentId',
        "Choose the applicant's written consent, uploaded to this application.",
      ),
    )
  })

  it('waives the clock with the chosen consent document', async () => {
    h.signIn(await h.actorFor('staff'))
    const { app, clockId } = await commissionClock()
    const consent = await applicationDocument(h.db, app)
    const result = await adjustClockAction(
      h.form({
        clockId,
        kind: 'waiver',
        reason: 'Applicant asked',
        applicantConsent: 'on',
        evidenceDocumentId: consent,
      }),
    )
    expect(result).toEqual({ ok: true, message: 'Clock adjusted.' })
    const [row] = await h.db
      .select({ evidence: clockAdjustments.evidenceDocumentId })
      .from(clockAdjustments)
      .where(eq(clockAdjustments.clockId, clockId))
    expect(row?.evidence).toBe(consent)
    const [clock] = await h.db.select().from(clocks).where(eq(clocks.id, clockId))
    expect(clock?.status).toBe('stopped')
  })

  it('offers the application documents only on the clock whose waiver needs consent', async () => {
    const { app } = await commissionClock()
    const consent = await applicationDocument(h.db, app)
    const view = await getStaffApplicationView(
      h.db,
      world.staff,
      app,
      new Date('2027-02-20T15:00:00Z'),
      new AbortController().signal,
    )
    const offered = (view?.clocks ?? []).map((c) => [
      c.ruleKey,
      c.consentDocuments?.map((d) => d.id) ?? null,
    ])
    expect(offered).toContainEqual(['xx.ma.commission', [consent]])
    expect(offered.filter(([, docs]) => docs !== null)).toHaveLength(1)
  })
})
