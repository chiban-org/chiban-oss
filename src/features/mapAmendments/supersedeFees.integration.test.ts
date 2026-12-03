import { and, desc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { feeAssessments } from '@/db/schema'
import { feeBalance } from '@/features/ledger/feeBalance'
import { postEntry } from '@/features/ledger/postEntry'
import { recordLegislativeAction } from '@/features/mapAmendments/recordLegislativeAction'
import { recordTransmittal } from '@/features/mapAmendments/transmittal'
import { setActivePackForTest } from '@/features/packs/registry'
import { BOARD_FEES } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import {
  applicationRow,
  at,
  completedMapAmendment,
  heldCommissionHearing,
  recommend,
  runDaily,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: MapAmendmentWorld

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  await saveAndPublish(handle.db, world.admin, 'fee_schedule', 'board-fees', {
    ...BOARD_FEES,
    lines: [
      ...BOARD_FEES.lines,
      {
        code: 'rezoning',
        label: 'Rezoning fee',
        due: 'at_approval',
        expr: { op: 'flat', cents: 25000 },
      },
    ],
  })
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function firedApproval(): Promise<string> {
  const app = await completedMapAmendment(handle.db, world)
  const { hearingId } = await heldCommissionHearing(handle.db, world, app)
  await recommend(handle.db, world, app, hearingId)
  await runDaily(handle.db, '2027-06-09')
  await recordTransmittal(
    handle.db,
    world.staff,
    { applicationId: app, transmittedOn: d('2027-03-20') },
    signal,
    at('2027-06-13'),
  )
  return app
}

function councilDenial(applicationId: string) {
  return recordLegislativeAction(
    handle.db,
    world.staff,
    {
      applicationId,
      votedOn: d('2027-05-29'),
      result: 'denied',
      path: 'commission_record',
      conditions: [],
      findings: 'Traffic.',
      planFinding: null,
      votesYes: 4,
      votesNo: 3,
      bodySize: 7,
    },
    signal,
    at('2027-06-13'),
  )
}

async function approvalLine(applicationId: string) {
  return (await feeBalance(handle.db, applicationId, signal)).lines.find(
    (l) => l.stage === 'at_approval',
  )
}

async function payApproval(applicationId: string) {
  const [assessment] = await handle.db
    .select()
    .from(feeAssessments)
    .where(
      and(eq(feeAssessments.applicationId, applicationId), eq(feeAssessments.stage, 'at_approval')),
    )
    .orderBy(desc(feeAssessments.sequence))
  const posted = await handle.db.transaction((tx) =>
    postEntry(
      tx,
      {
        entryType: 'payment',
        method: 'cash',
        amountCents: 25000,
        postedAt: at('2027-06-10'),
        payerName: 'Rowan Hale',
        actor: { kind: 'user', userId: world.staff.userId },
        allocations: [
          {
            targetKind: 'fee_assessment_line',
            applicationId,
            feeAssessmentId: assessment?.id ?? '',
            stage: 'at_approval',
            feeCode: 'rezoning',
            amountCents: 25000,
          },
        ],
      },
      signal,
    ),
  )
  expect(posted.ok).toBe(true)
}

describe('fees on an approval that a council vote supersedes', () => {
  it('reverses the unpaid approval assessment when a council denial replaces the approval', async () => {
    const app = await firedApproval()
    expect(await approvalLine(app)).toMatchObject({ assessedCents: 25000, dueCents: 25000 })
    expect((await councilDenial(app)).ok).toBe(true)
    expect(await approvalLine(app)).toBeUndefined()
  })

  it('refuses the supersession for staff to resolve by hand when the approval fee was paid', async () => {
    const app = await firedApproval()
    await payApproval(app)
    const refused = await councilDenial(app)
    expect(refused.ok ? null : refused.error).toBe('approval_fees_paid')
    expect(await applicationRow(handle.db, app)).toMatchObject({ state: 'decided' })
  })
})
