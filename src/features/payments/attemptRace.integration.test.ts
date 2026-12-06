import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { paymentAttempts } from '@/db/schema'
import type { AllocationInput } from '@/features/ledger/types'
import { setActivePackForTest } from '@/features/packs/registry'
import { createAttempt } from '@/features/payments/attempts'
import { BOARD_FEES } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled, heldBeforeCommit } from '@/test/lockWait'
import { firedCase } from '@/test/mapAmendmentFired'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { lateDenial } from '@/test/mapAmendmentMoves'
import { approvalAssessmentTotals } from '@/test/mapAmendmentReads'
import { at } from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { setupPayments } from '@/test/paymentFixtures'

const signal = new AbortController().signal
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

describe('a payment attempt racing a fee reversal', () => {
  it('waits for the superseding vote and then plans nothing for the reversed approval fee', async () => {
    const app = await firedCase(handle.db, world)
    await setupPayments(handle.db, world.admin)
    const gate = heldBeforeCommit(handle.db)
    const denying = lateDenial(gate.db, world, app, '2027-05-29', at('2027-06-13'))
    await gate.written
    const paying = handle.db.transaction((tx) =>
      createAttempt(
        tx,
        world.applicant,
        { channel: 'card_online', applicationIds: [app], payerName: 'Rowan Hale' },
        signal,
      ),
    )
    const waited = await blockedOrSettled(handle.db, paying)
    gate.commit()
    const denied = await denying
    await paying
    expect(waited).toBe('blocked')
    expect(denied.ok).toBe(true)
    expect(await approvalAssessmentTotals(handle.db, app)).toEqual([25000, 0])
    const planned = (await handle.db.select().from(paymentAttempts)).flatMap(
      (a) => a.plannedAllocations as AllocationInput[],
    )
    expect(planned.filter((p) => p.stage === 'at_approval')).toEqual([])
  })
})
