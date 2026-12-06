import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { feeAssessments } from '@/db/schema'
import { recordCounterPayment } from '@/features/counter/counterPayment'
import { restrictionFeeRefundDue } from '@/features/followUps/refundDue'
import { setActivePackForTest } from '@/features/packs/registry'
import { BOARD_FEES } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { requestReview } from '@/test/mapAmendmentMoves'
import {
  at,
  completedMapAmendment,
  heldCommissionHearing,
  recommend,
  runDaily,
  transmit,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT_FEE } from '@/test/packs/xx/mapAmendmentFee'

const signal = new AbortController().signal
let handle: TestDb
let world: MapAmendmentWorld

async function paidCase(): Promise<string> {
  const app = await completedMapAmendment(handle.db, world)
  const [assessment] = await handle.db
    .select({ id: feeAssessments.id })
    .from(feeAssessments)
    .where(eq(feeAssessments.applicationId, app))
  const line = (feeCode: string, amountCents: number) => ({
    targetKind: 'fee_assessment_line' as const,
    applicationId: app,
    feeAssessmentId: assessment?.id ?? '',
    stage: 'at_intake' as const,
    feeCode,
    amountCents,
  })
  const paid = await recordCounterPayment(
    handle.db,
    world.staff,
    {
      method: 'cash',
      amountCents: 5650,
      payerName: 'Pat Owner',
      allocations: [line('clerk_filing', 4600), line('clerk_completion', 1050)],
    },
    signal,
    at('2027-01-14'),
  )
  if (!paid.ok) throw new Error(`payment: ${paid.error}`)
  return app
}

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT_FEE)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  await saveAndPublish(handle.db, world.admin, 'fee_schedule', 'board-fees', {
    ...BOARD_FEES,
    lines: [
      ...BOARD_FEES.lines,
      {
        code: 'clerk_filing',
        label: 'clerk_filing',
        due: 'at_intake',
        expr: { op: 'flat', cents: 4600 },
        townSets: true,
      },
      {
        code: 'clerk_completion',
        label: 'clerk_completion',
        due: 'at_intake',
        expr: { op: 'flat', cents: 1050 },
        townSets: true,
      },
    ],
  })
  await publishLocalOptions(handle.db, world.admin, { map_amendment_regime: 'krs_100_2111' })
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe("the clerk's fee refund prompt on a runner case", () => {
  it('prompts nothing while a paid runner case is open', async () => {
    const app = await paidCase()
    const { hearingId } = await heldCommissionHearing(handle.db, world, app)
    await recommend(handle.db, world, app, hearingId, { votedOn: '2027-05-04' })
    await transmit(handle.db, world, app, '2027-05-06')
    expect(await restrictionFeeRefundDue(handle.db, app, signal)).toBeNull()
  })

  it('prompts nothing once a request reopens the decision and supersedes its final action', async () => {
    const app = await paidCase()
    const { hearingId } = await heldCommissionHearing(handle.db, world, app)
    await recommend(handle.db, world, app, hearingId, { votedOn: '2027-05-04' })
    await runDaily(handle.db, '2027-05-26')
    expect((await restrictionFeeRefundDue(handle.db, app, signal))?.cents).toBe(5650)
    const late = await requestReview(
      handle.db,
      world,
      app,
      '2027-05-24',
      at('2027-06-03'),
      'request_review_late',
    )
    expect(late.ok).toBe(true)
    expect(await restrictionFeeRefundDue(handle.db, app, signal)).toBeNull()
  })
})
