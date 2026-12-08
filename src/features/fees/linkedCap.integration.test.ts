import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { assessFees } from '@/features/fees/assess'
import type { FeeComputation } from '@/features/fees/computeFees'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { withPackForTest } from '@/features/packs/registry'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_FEE_LINES_PACK,
  XX_FEE_LINES_SCHEDULE,
  XX_RESUBMISSION_OF,
} from '@/test/packs/xx/vocabulary/feeLines'
import { centsByCode } from '@/test/packs/xx/vocabulary/feeLinesKit'
import { issuesOf } from '@/test/packs/xx/vocabulary/helpers'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
  await saveAndPublish(handle.db, world.admin, 'fee_schedule', 'bp-fees', XX_FEE_LINES_SCHEDULE)
})
afterEach(async () => {
  await handle.drop()
})

async function assess(applicationId: string, stage: 'at_intake' | 'at_approval') {
  const r = await handle.db.transaction((tx) =>
    assessFees(tx, applicationId, stage, world.staff, signal),
  )
  expect(r.ok).toBe(true)
  if (!r.ok) return { lines: [], totalCents: null, complete: false }
  const [row] = await handle.db.query.feeAssessments.findMany({
    where: (t, { eq }) => eq(t.id, r.value.assessmentId),
  })
  return row?.computation as FeeComputation
}

describe('a resubmission fee capped by the linked case', () => {
  it('declares the link kind without a pack issue', () => {
    expect(issuesOf(XX_FEE_LINES_PACK.manifest)).toEqual([])
  })

  it('reads the linked case assessed base and holds the resubmission fee to half of it', async () => {
    const original = await makeApplication(handle.db, world)
    expect(centsByCode(await assess(original.applicationId, 'at_approval'))).toEqual([
      ['base', 20000],
      ['surcharge', 300],
    ])
    const resubmission = await makeApplication(handle.db, world)
    expect(centsByCode(await assess(resubmission.applicationId, 'at_intake'))).toEqual([
      ['resubmit', 20000],
    ])
    await handle.db.transaction((tx) =>
      withPackForTest(XX_FEE_LINES_PACK, () =>
        linkCases(tx, {
          linkKind: XX_RESUBMISSION_OF,
          from: { kind: 'application', id: resubmission.applicationId },
          to: { kind: 'application', id: original.applicationId },
          targetTransitionId: null,
          createdOn: '2027-03-02' as CivilDate,
        }),
      ),
    )
    expect(centsByCode(await assess(resubmission.applicationId, 'at_intake'))).toEqual([
      ['resubmit', 10000],
    ])
  })
})
