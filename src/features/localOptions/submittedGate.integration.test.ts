import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { attestationHash, submitApplication } from '@/features/applications/submitApplication'
import { buildGateDefinition, registerGate } from '@/features/gates/registry'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { appTypeBody } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import {
  XX_SITE_REVIEW,
  XX_SITE_REVIEW_GATE,
  XX_SITE_REVIEW_GATE_KEY,
  XX_SITE_REVIEW_OPTION_KEY,
} from '@/test/packs/xx/submittedGate'

const signal = new AbortController().signal
const NOW = new Date('2027-03-02T17:00:00Z')
let handle: TestDb
let world: PermitWorld

beforeAll(() => {
  setActivePackForTest(XX_SITE_REVIEW)
  registerGate(
    buildGateDefinition(XX_SITE_REVIEW_GATE, () =>
      Promise.resolve({ status: 'blocked', reason: 'No site review is on file' }),
    ),
  )
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db, {
    buildingType: {
      classification: 'xx.building_permit',
      bindings: ['xx.bp.decision', XX_SITE_REVIEW_GATE_KEY],
    },
  })
})
afterEach(async () => {
  await handle.drop()
})

function publishSiteReview(on: boolean) {
  return publishLocalOptions(handle.db, world.admin, {
    'xx.permits_issued': true,
    'xx.code': 'xx.code.a',
    [XX_SITE_REVIEW_OPTION_KEY]: on,
  })
}

async function submit(applicationId: string) {
  return await submitApplication(
    handle.db,
    world.applicant,
    {
      applicationId,
      values: { classification: 'residential' },
      attestation: { statementSha256: attestationHash(appTypeBody().attestationText) },
    },
    signal,
    NOW,
  )
}

async function stateOf(applicationId: string) {
  const [row] = await handle.db
    .select({ state: applications.state, applicability: applications.applicability })
    .from(applications)
    .where(eq(applications.id, applicationId))
  return row
}

describe('a submission gate controlled by a default-off local option', () => {
  it('blocks the submission when the town has switched the option on', async () => {
    await publishSiteReview(true)
    const app = await makeApplication(handle.db, world, {}, NOW)
    const result = await submit(app.applicationId)
    const blocked =
      !result.ok && typeof result.error === 'object' && 'gateBlocked' in result.error
        ? result.error.gateBlocked.map((g) => [g.key, g.effective])
        : result
    expect(blocked).toEqual([[XX_SITE_REVIEW_GATE_KEY, 'blocked']])
    expect(await stateOf(app.applicationId)).toEqual({ state: 'draft', applicability: null })
  })

  it('lets the submission through when the town leaves the option off', async () => {
    await publishSiteReview(false)
    const app = await makeApplication(handle.db, world, {}, NOW)
    expect((await submit(app.applicationId)).ok).toBe(true)
    expect((await stateOf(app.applicationId))?.applicability).toMatchObject({
      [XX_SITE_REVIEW_OPTION_KEY]: false,
    })
  })
})
