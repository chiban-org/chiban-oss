import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { availableMoves } from '@/features/lifecycle/runner/availableMoves'
import { runMove } from '@/features/lifecycle/runner/runMove'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const NOW = new Date('2027-04-15T16:00:00Z')
const SWITCH = 'xx.direct_issue'

let handle: TestDb
let world: AppLifecycleWorld
let counterCase: CaseRef
let reviewedCase: CaseRef

function typeBody(key: string, switches?: Record<string, boolean>) {
  return appTypeBody({
    key,
    prefix: key,
    classification: 'xx.building_permit',
    bindings: ['xx.bp.decision'],
    workflow: {
      allowsDirectIssue: false,
      substeps: [],
      closesOn: 'certificate_of_occupancy',
      ...(switches === undefined ? {} : { switches }),
    },
  })
}

async function submittedCase(typeKey: string): Promise<CaseRef> {
  const made = await makeApplication(handle.db, world, { state: 'submitted' }, NOW, typeKey)
  return { kind: 'application', id: made.applicationId }
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    'XC',
    typeBody('XC', { [SWITCH]: true }),
  )
  await saveAndPublish(handle.db, world.admin, 'application_type', 'XR', typeBody('XR'))
  counterCase = await submittedCase('XC')
  reviewedCase = await submittedCase('XR')
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function runIssueAtCounter(ref: CaseRef) {
  const row = await loadCaseRow(handle.db, ref)
  return await handle.db.transaction((tx) =>
    runMove(
      tx,
      {
        case: ref,
        transitionKey: 'issue_at_counter',
        expectedRowVersion: row?.rowVersion ?? 0,
        payload: { acted_on: '2027-04-15' },
        effectiveOn: '2027-04-15' as CivilDate,
        decidedBy: { kind: 'person', userId: world.staff.userId },
        recordedBy: world.staff,
      },
      signal,
      NOW,
    ),
  )
}

describe('switches read from the case type', () => {
  it('offers the counter issue to a case whose type switches it on', async () =>
    expect(
      (await availableMoves(handle.db, counterCase, world.staff, signal, NOW)).map(
        (m) => m.transitionKey,
      ),
    ).toContain('issue_at_counter'))

  it('does not offer it to a case whose type leaves it off', async () =>
    expect(
      (await availableMoves(handle.db, reviewedCase, world.staff, signal, NOW)).map(
        (m) => m.transitionKey,
      ),
    ).not.toContain('issue_at_counter'))

  it('refuses the counter issue on a case whose type leaves it off', async () => {
    const refused = await runIssueAtCounter(reviewedCase)
    expect(refused.ok ? null : refused.error).toBe('switch_off')
  })

  it('records the counter issue on a case whose type switches it on', async () =>
    expect((await runIssueAtCounter(counterCase)).ok).toBe(true))
})
