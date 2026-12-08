import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { loadApplicationContext } from '@/features/applications/context'
import { assessFees } from '@/features/fees/assess'
import type { FeeScheduleBody } from '@/features/fees/feeSchema'
import { previewFees } from '@/features/fees/preview'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { withPackForTest } from '@/features/packs/registry'
import { feesWouldChange } from '@/features/permits/correction/feeCheck'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_FEE_LINES_PACK, XX_RESUBMISSION_OF } from '@/test/packs/xx/vocabulary/feeLines'
import { centsByCode } from '@/test/packs/xx/vocabulary/feeLinesKit'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let world: PermitWorld

const RESUBMISSION: FeeScheduleBody = {
  key: 'bp-fees',
  lines: [
    { code: 'base', label: 'Base', due: 'at_approval', expr: { op: 'flat', cents: 20000 } },
    {
      code: 'resubmit',
      label: 'Resubmission review (Vellmora Fee Act 3)',
      due: 'at_approval',
      expr: {
        op: 'cap_by_linked',
        link: XX_RESUBMISSION_OF,
        line: 'base',
        basisPoints: 5000,
        of: {
          op: 'per_unit',
          source: { kind: 'field', field: 'finished_sq_ft' },
          centsPerUnit: 100,
        },
      },
    },
  ],
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
  await saveAndPublish(handle.db, world.admin, 'fee_schedule', 'bp-fees', RESUBMISSION)
})
afterEach(async () => {
  await handle.drop()
})

async function linkedResubmission(): Promise<string> {
  const original = await makeApplication(handle.db, world)
  await handle.db.transaction((tx) =>
    assessFees(tx, original.applicationId, 'at_approval', world.staff, signal),
  )
  const resubmission = await makeApplication(handle.db, world, {
    values: { finished_sq_ft: '200' },
  })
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
  return resubmission.applicationId
}

async function contextOf(id: string) {
  const app = await loadApplicationContext(handle.db, id, signal)
  if (app === null) throw new AppError(ErrorIds.DB_INVARIANT, 'missing application')
  return app
}

describe('fee pricers outside the assessment read the linked case', () => {
  it('previews the resubmission fee held to half the linked base', async () => {
    const preview = await previewFees(
      handle.db,
      await contextOf(await linkedResubmission()),
      signal,
    )
    expect(preview === null ? null : centsByCode(preview)).toEqual([
      ['base', 20000],
      ['resubmit', 10000],
    ])
  })

  it('sees no fee change when a correction moves only a line the linked cap holds', async () => {
    const app = await contextOf(await linkedResubmission())
    expect(
      await feesWouldChange(handle.db, app, { ...app.values, finished_sq_ft: '300' }, signal),
    ).toBe(false)
  })
})
