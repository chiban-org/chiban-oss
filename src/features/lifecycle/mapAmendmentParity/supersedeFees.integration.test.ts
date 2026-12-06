import { and, desc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { feeAssessments, ledgerAllocations } from '@/db/schema'
import { postEntry } from '@/features/ledger/postEntry'
import { setActivePackForTest } from '@/features/packs/registry'
import { BOARD_FEES } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { firedCase } from '@/test/mapAmendmentFired'
import {
  type MapAmendmentWorld,
  setupMapAmendmentWorld,
  stateOf,
} from '@/test/mapAmendmentFixtures'
import { adopt, lateDenial } from '@/test/mapAmendmentMoves'
import { approvalAssessmentTotals, auditActions } from '@/test/mapAmendmentReads'
import { at } from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { insertOpenAttempt, setupPayments } from '@/test/paymentFixtures'

const signal = new AbortController().signal
let handle: TestDb
let world: MapAmendmentWorld

const errorOf = (result: { ok: true } | { ok: false; error: unknown }) =>
  result.ok ? null : result.error
const denial = (app: string) => lateDenial(handle.db, world, app, '2027-05-29', at('2027-06-13'))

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

describe('fees on an approval that a council vote supersedes', () => {
  it('reverses the unpaid approval assessment when a council denial replaces the approval', async () => {
    const app = await firedCase(handle.db, world)
    expect(await approvalAssessmentTotals(handle.db, app)).toEqual([25000])
    expect((await denial(app)).ok).toBe(true)
    expect(await approvalAssessmentTotals(handle.db, app)).toEqual([25000, 0])
    expect(await auditActions(handle.db, app)).toContain('fees.assessment_reversed')
  })

  it('refuses the supersession for staff to resolve by hand when the approval fee was paid', async () => {
    const app = await firedCase(handle.db, world)
    await payApproval(app)
    expect(errorOf(await denial(app))).toBe('effect_failed')
    expect(await approvalAssessmentTotals(handle.db, app)).toEqual([25000])
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'final_by_law' })
  })

  it('keeps a paid fee when the late council vote adopts the same approval', async () => {
    const app = await firedCase(handle.db, world)
    await payApproval(app)
    const adopted = await adopt(handle.db, world, app, {
      key: 'final_action_late',
      votedOn: '2027-05-29',
      now: at('2027-06-13'),
    })
    expect(errorOf(adopted)).toBeNull()
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'adopted' })
    expect(await approvalAssessmentTotals(handle.db, app)).toEqual([25000])
    expect(await auditActions(handle.db, app)).not.toContain('fees.assessment_reversed')
    const allocations = await handle.db
      .select({ amountCents: ledgerAllocations.amountCents })
      .from(ledgerAllocations)
      .where(eq(ledgerAllocations.applicationId, app))
    expect(allocations).toEqual([{ amountCents: 25000 }])
  })

  it.each([
    ['pending', false],
    ['unknown', true],
  ])('refuses on a %s payment attempt and reverses nothing', async (_name, outcomeUnknown) => {
    const app = await firedCase(handle.db, world)
    const { accountId } = await setupPayments(handle.db, world.admin)
    await insertOpenAttempt(handle.db, { accountId, applicationId: app, outcomeUnknown })
    expect(errorOf(await denial(app))).toBe('effect_failed')
    expect(await approvalAssessmentTotals(handle.db, app)).toEqual([25000])
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'final_by_law' })
  })
})
