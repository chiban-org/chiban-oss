import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { clocks } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ClockRule, PackRule } from '@/features/packs/schema'
import { getPortalApplicationView } from '@/features/portal/portalView'
import { setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_PACK } from '@/test/packs/xx'
import { xxPackWith } from '@/test/packs/xx/variants'

const signal = new AbortController().signal
const KEY = 'xx.portal.reply'

function baseRule(): ClockRule {
  const rule = XX_PACK.manifest.rules.find((r) => r.key === 'xx.bp.decision')
  if (rule?.kind !== 'clock') {
    throw new AppError(ErrorIds.DB_INVARIANT, 'no xx decision rule', { key: 'xx.bp.decision' })
  }
  return rule
}

const RULES: PackRule[] = [
  ...XX_PACK.manifest.rules,
  { ...baseRule(), key: KEY, version: 1, label: 'Reply deadline', satisfiedBy: ['decided'] },
  {
    ...baseRule(),
    key: KEY,
    version: 2,
    label: 'Reply deadline',
    satisfiedBy: ['decision_notice_sent'],
  },
]

const TWO_VERSIONS = xxPackWith({
  manifest: { rules: RULES },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})

let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function clockOn(applicationId: string, version: number, due: string, createdAt: Date) {
  return {
    applicationId,
    caseKind: 'application' as const,
    caseId: applicationId,
    ruleKey: KEY,
    ruleVersion: version,
    packVersion: 'test',
    startEvent: 'application_completed',
    startDate: '2027-03-01',
    lengthValue: 21,
    lengthUnit: 'days' as const,
    countingMethod: 'calendar',
    computedDue: due,
    currentDue: due,
    status: 'running' as const,
    source: 'pack_rule' as const,
    createdAt,
  }
}

describe('the decision deadline on the applicant page', () => {
  it('reads each clock by the rule version it was started under', async () => {
    const world = await setupAppLifecycleWorld(handle.db, TWO_VERSIONS)
    const app = await makeApplication(handle.db, world, { state: 'under_review' })
    await handle.db
      .insert(clocks)
      .values([
        clockOn(app.applicationId, 1, '2099-01-31', new Date('2027-03-01T12:00:00Z')),
        clockOn(app.applicationId, 2, '2020-01-31', new Date('2027-03-02T12:00:00Z')),
      ])
    const view = await getPortalApplicationView(
      handle.db,
      world.applicant,
      app.applicationId,
      signal,
    )
    if (!view.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'portal view', { error: view.error })
    expect(view.value.decisionDue).toEqual({ date: '2099-01-31', late: false })
  })
})
