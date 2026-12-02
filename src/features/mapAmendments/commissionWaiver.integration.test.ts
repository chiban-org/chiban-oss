import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clockAdjustments, clocks } from '@/db/schema'
import { adjustClock, checkAdjustment } from '@/features/clocks/adjustClock'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { applicationDocument, clockIdOf, completedMapAmendment } from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { XX_MA_CLOCKS } from '@/test/packs/xx/mapAmendmentRules'

const signal = new AbortController().signal
let handle: TestDb
let world: MapAmendmentWorld
let app: string
let clockId: string

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  app = await completedMapAmendment(handle.db, world)
  clockId = await clockIdOf(handle.db, app, 'xx.ma.commission')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function statusOf(id: string): Promise<string | undefined> {
  const [row] = await handle.db.select().from(clocks).where(eq(clocks.id, id))
  return row?.status
}

describe('a commission clock waiver', () => {
  it('refuses a waiver without the applicant consent', async () => {
    const refused = await adjustClock(
      handle.db,
      world.staff,
      { clockId, kind: 'waiver', reason: 'Applicant asked' },
      signal,
    )
    expect(refused.ok ? null : refused.error).toBe('consent_required')
  })

  it('refuses a waiver without the written consent document', async () => {
    const refused = await adjustClock(
      handle.db,
      world.staff,
      { clockId, kind: 'waiver', reason: 'Applicant asked', applicantConsent: true },
      signal,
    )
    expect(refused.ok ? null : refused.error).toBe('consent_evidence_required')
  })

  it('refuses a consent document filed on another application', async () => {
    const other = await completedMapAmendment(handle.db, world)
    const refused = await adjustClock(
      handle.db,
      world.staff,
      {
        clockId,
        kind: 'waiver',
        reason: 'Applicant asked',
        applicantConsent: true,
        evidenceDocumentId: await applicationDocument(handle.db, other),
      },
      signal,
    )
    expect(refused.ok ? null : refused.error).toBe('consent_evidence_required')
  })

  it('records the waiver with the document and stops the clock', async () => {
    const consentDoc = await applicationDocument(handle.db, app)
    const waived = await adjustClock(
      handle.db,
      world.staff,
      {
        clockId,
        kind: 'waiver',
        reason: 'Applicant asked',
        applicantConsent: true,
        evidenceDocumentId: consentDoc,
      },
      signal,
    )
    expect(waived.ok).toBe(true)
    const [row] = await handle.db
      .select()
      .from(clockAdjustments)
      .where(eq(clockAdjustments.clockId, clockId))
    expect(row).toMatchObject({
      kind: 'waiver',
      applicantConsent: true,
      evidenceDocumentId: consentDoc,
    })
    expect(await statusOf(clockId)).toBe('stopped')
  })

  it('leaves waivers on clocks without waiverConsent as they are', () => {
    const rule = XX_MA_CLOCKS.find((r) => r.key === 'xx.ma.commission')
    if (rule === undefined) throw new Error('no commission rule')
    const { waiverConsent: _, ...plain } = rule
    expect(checkAdjustment(plain, { kind: 'waiver' })).toBeNull()
    expect(checkAdjustment(rule, { kind: 'waiver', applicantConsent: true })).toBe(
      'consent_evidence_required',
    )
  })
})
