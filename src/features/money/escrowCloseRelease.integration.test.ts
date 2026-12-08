import { and, eq, isNull } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caseHolds, escrowAccounts, townPayables } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { at16, type LifecycleWorld, move, openSiteReview } from '@/test/lifecycleFixtures'
import { applicationDocument } from '@/test/mapAmendmentSteps'
import { XX_SR_DECISION_KEY } from '@/test/packs/xx/lifecycleRules'
import { setupExtensionWorld } from '@/test/packs/xx/vocabulary/clockExtensionsWorld'
import {
  ESCROW_INITIAL_FIELD,
  XX_ESCROW,
  XX_ESCROW_LOW,
  XX_ESCROW_MOVES,
} from '@/test/packs/xx/vocabulary/refundsEscrow'
import { postAction, submitPanelForm } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'

const RELEASE_TOLLS_UNTOLLABLE_CLOCK: StatePack = {
  ...XX_ESCROW,
  manifest: {
    ...XX_ESCROW.manifest,
    rules: XX_ESCROW.manifest.rules.map((r) =>
      r.kind === 'clock' && r.key === XX_SR_DECISION_KEY
        ? { ...r, allowedAdjustments: ['extension' as const] }
        : r,
    ),
    holdKinds: (XX_ESCROW.manifest.holdKinds ?? []).map((k) =>
      k.key === XX_ESCROW_LOW
        ? {
            key: k.key,
            label: k.label,
            onRelease: [
              {
                type: 'adjust_clock',
                clock: XX_SR_DECISION_KEY,
                kind: 'tolling',
                days: 5,
                reason: 'The escrow was refilled.',
                ifOpen: true as const,
              },
            ],
          }
        : k,
    ),
  },
}

let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupExtensionWorld(handle.db, RELEASE_TOLLS_UNTOLLABLE_CLOCK)
  ref = await openSiteReview(handle.db, world, '2027-01-04')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function staffPost(
  action: (formData: FormData) => Promise<unknown>,
  fields: Record<string, string>,
  day: string,
) {
  return await postAction(
    handle.db,
    await staffActor(handle.db, 'finance'),
    action as Parameters<typeof postAction>[2],
    fields,
    at16(day),
  )
}

async function lowEscrow(): Promise<string> {
  const opened = await submitPanelForm(
    handle.db,
    world.staff,
    ref,
    XX_ESCROW_MOVES.open,
    { acted_on: '2027-01-04', [ESCROW_INITIAL_FIELD]: '6000.00' },
    at16('2027-01-04'),
  )
  expect(opened).toMatchObject({ ok: true })
  expect(await move(handle.db, world, ref, 'take_up', {}, '2027-01-15')).toMatchObject({
    ok: true,
  })
  const [account] = await handle.db.select().from(escrowAccounts)
  const accountId = account?.id ?? ''
  const { escrowDepositAction, escrowVoucherAction } = await import(
    '@/app/(staff)/staff/money/escrowActions'
  )
  const deposit = {
    accountId,
    depositedOn: '2027-01-04',
    amount: '6000.00',
    method: 'cash',
    payerName: 'Pat Applicant',
  }
  expect(await staffPost(escrowDepositAction, deposit, '2027-01-04')).toMatchObject({ ok: true })
  const voucher = {
    accountId,
    voucherOn: '2027-02-01',
    amount: '4500.00',
    professional: 'Rowan Engineering',
    documentId: await applicationDocument(handle.db, ref.id, 'Engineer invoice'),
  }
  expect(await staffPost(escrowVoucherAction, voucher, '2027-02-01')).toMatchObject({ ok: true })
  return accountId
}

async function expectStillOpen(accountId: string): Promise<void> {
  const [after] = await handle.db
    .select({ closedOn: escrowAccounts.closedOn })
    .from(escrowAccounts)
    .where(eq(escrowAccounts.id, accountId))
  expect(after?.closedOn).toBeNull()
  expect(await handle.db.select().from(townPayables)).toEqual([])
  const held = await handle.db
    .select()
    .from(caseHolds)
    .where(and(eq(caseHolds.holdKind, XX_ESCROW_LOW), isNull(caseHolds.releasedOn)))
  expect(held).toHaveLength(1)
}

const NOT_RELEASED =
  'The hold this escrow placed could not be lifted, so the account was not closed.'

describe('closing an escrow whose low-balance hold cannot be released', () => {
  it('refuses the staff close-out and leaves the account open', async () => {
    const accountId = await lowEscrow()
    const { closeEscrowAction } = await import('@/app/(staff)/staff/money/escrowActions')
    const closed = await staffPost(
      closeEscrowAction,
      { accountId, closedOn: '2027-03-01' },
      '2027-03-01',
    )
    expect(closed).toEqual({ ok: false, error: NOT_RELEASED })
    await expectStillOpen(accountId)
  })

  it('refuses the move that closes the account', async () => {
    const accountId = await lowEscrow()
    const closed = await submitPanelForm(
      handle.db,
      world.staff,
      ref,
      XX_ESCROW_MOVES.close,
      { acted_on: '2027-03-01' },
      at16('2027-03-01'),
    )
    expect(closed).toEqual({ ok: false, error: 'This step could not be completed.' })
    await expectStillOpen(accountId)
  })
})
