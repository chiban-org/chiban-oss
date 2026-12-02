import { ME_PACK } from '@packs/me'
import { ME_CLASSIFICATIONS } from '@packs/me/classifications'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, clocks } from '@/db/schema'
import { transitionApplication } from '@/features/applications/transition'
import { startClocksFor } from '@/features/clocks/startClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import {
  type ClockRule,
  type OperationOfLawConsequence,
  PackManifestSchema,
  type StatePack,
} from '@/features/packs/schema'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { signedOffReview } from '@/test/reviewFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const NOW = new Date('2027-03-02T17:00:00Z')
const KEY = 'me.bp.decision'
const TYPE_KEY = 'MEBP'
const BINDINGS =
  ME_CLASSIFICATIONS.find((c) => c.key === 'me.building_permit')?.mandatoryRuleKeys ?? []

type SatisfiedBy = 'decision' | 'decision_notice'

function maineRule(): ClockRule {
  const rule = ME_PACK.manifest.rules.find((r) => r.key === KEY)
  if (rule?.kind !== 'clock') throw new TypeError(KEY)
  return rule
}

function consequenceWith(satisfiedBy: SatisfiedBy): OperationOfLawConsequence {
  const { consequence } = maineRule()
  if (consequence.kind !== 'by_operation_of_law') throw new TypeError(KEY)
  return { ...consequence, satisfiedBy }
}

function maineWithVersions(...satisfiedBy: SatisfiedBy[]): StatePack {
  const versions: ClockRule[] = satisfiedBy.map((each, i) => ({
    ...maineRule(),
    version: i + 1,
    consequence: consequenceWith(each),
  }))
  const rules = [...ME_PACK.manifest.rules.filter((r) => r.key !== KEY), ...versions]
  return { ...ME_PACK, manifest: PackManifestSchema.parse({ ...ME_PACK.manifest, rules }) }
}

let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
  setActivePackForTest(ME_PACK)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    TYPE_KEY,
    appTypeBody({
      key: TYPE_KEY,
      prefix: 'MB',
      classification: 'me.building_permit',
      bindings: BINDINGS,
    }),
  )
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function clockOnVersion(pack: StatePack) {
  setActivePackForTest(pack)
  const app = await makeApplication(handle.db, world, { state: 'under_review' }, NOW, TYPE_KEY)
  await handle.db.transaction((tx) =>
    startClocksFor(
      tx,
      app.applicationId,
      'application_received',
      '2027-03-01' as CivilDate,
      signal,
    ),
  )
  await signedOffReview(handle.db, world, app.applicationId, signal)
  return app.applicationId
}

async function decide(applicationId: string) {
  const [row] = await handle.db
    .select({ rowVersion: applications.rowVersion })
    .from(applications)
    .where(eq(applications.id, applicationId))
  const moved = await handle.db.transaction((tx) =>
    transitionApplication(
      tx,
      world.staff,
      {
        applicationId,
        to: 'decided',
        expectedRowVersion: row?.rowVersion ?? 0,
        onDate: '2027-03-10' as CivilDate,
      },
      signal,
      NOW,
    ),
  )
  expect(moved.ok).toBe(true)
}

async function decisionClock(applicationId: string) {
  const rows = await handle.db.select().from(clocks).where(eq(clocks.applicationId, applicationId))
  const found = rows.find((c) => c.ruleKey === KEY)
  return { version: found?.ruleVersion, status: found?.status }
}

describe('deciding a building permit whose decision rule has two versions', () => {
  it('leaves a v1 clock owed a written notice open when v2 is satisfied by deciding', async () => {
    const applicationId = await clockOnVersion(ME_PACK)
    setActivePackForTest(maineWithVersions('decision_notice', 'decision'))
    await decide(applicationId)
    expect(await decisionClock(applicationId)).toEqual({ version: 1, status: 'running' })
  })

  it('meets a v1 clock satisfied by deciding when v2 needs a written notice', async () => {
    const applicationId = await clockOnVersion(maineWithVersions('decision'))
    setActivePackForTest(maineWithVersions('decision', 'decision_notice'))
    await decide(applicationId)
    expect(await decisionClock(applicationId)).toEqual({ version: 1, status: 'met' })
  })

  it('leaves the Maine clock open on deciding, as today', async () => {
    const applicationId = await clockOnVersion(ME_PACK)
    await decide(applicationId)
    expect(await decisionClock(applicationId)).toEqual({ version: 1, status: 'running' })
  })
})
