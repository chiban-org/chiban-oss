import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { escrowAccounts } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ActionResult } from '@/server/actionRunner'
import { closureLockFirst } from '@/test/caseLockRace'
import { makeTestDb, type TestDb } from '@/test/db'
import { at16, type LifecycleWorld, openSiteReview } from '@/test/lifecycleFixtures'
import { applicationDocument } from '@/test/mapAmendmentSteps'
import { setupExtensionWorld } from '@/test/packs/xx/vocabulary/clockExtensionsWorld'
import {
  ESCROW_INITIAL_FIELD,
  XX_ESCROW,
  XX_ESCROW_MOVES,
} from '@/test/packs/xx/vocabulary/refundsEscrow'
import { postAction, submitPanelForm } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'
import { err, ok } from '@/types/result'

let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef
let accountId: string

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupExtensionWorld(handle.db, XX_ESCROW)
  ref = await openSiteReview(handle.db, world, '2027-01-04')
  await submitPanelForm(
    handle.db,
    world.staff,
    ref,
    XX_ESCROW_MOVES.open,
    { acted_on: '2027-01-04', [ESCROW_INITIAL_FIELD]: '6000.00' },
    at16('2027-01-04'),
  )
  const [account] = await handle.db
    .select()
    .from(escrowAccounts)
    .where(eq(escrowAccounts.caseId, ref.id))
  accountId = account?.id ?? ''
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

type Action = (formData: FormData) => Promise<ActionResult>

async function raced(actor: Actor, action: Action, entries: Record<string, string>, day: string) {
  return await closureLockFirst(handle.db, ref, async () => {
    const sent = await postAction(handle.db, actor, action, entries, at16(day))
    return sent.ok ? ok(sent) : err(sent.error)
  })
}

async function actions() {
  return await import('@/app/(staff)/staff/money/escrowActions')
}

describe('escrow entry points take the closure lock first', () => {
  it('waits before it records a deposit', async () => {
    const race = await raced(
      world.staff,
      (await actions()).escrowDepositAction,
      { accountId, depositedOn: '2027-01-04', amount: '6000.00', method: 'cash', payerName: 'Pat' },
      '2027-01-04',
    )
    expect({ waited: race.waited, free: race.free }).toEqual({ waited: 'blocked', free: true })
    expect(race.result).toMatchObject({ ok: true })
  })

  it('waits before it draws a voucher', async () => {
    const { escrowDepositAction, escrowVoucherAction } = await actions()
    await postAction(
      handle.db,
      world.staff,
      escrowDepositAction,
      { accountId, depositedOn: '2027-01-04', amount: '6000.00', method: 'cash', payerName: 'Pat' },
      at16('2027-01-04'),
    )
    const documentId = await applicationDocument(handle.db, ref.id, 'Engineer invoice')
    const race = await raced(
      await staffActor(handle.db, 'finance'),
      escrowVoucherAction,
      { accountId, voucherOn: '2027-02-01', amount: '100.00', professional: 'Rowan', documentId },
      '2027-02-01',
    )
    expect({ waited: race.waited, free: race.free }).toEqual({ waited: 'blocked', free: true })
    expect(race.result).toMatchObject({ ok: true })
  })

  it('waits before it closes the account', async () => {
    const race = await raced(
      await staffActor(handle.db, 'finance'),
      (await actions()).closeEscrowAction,
      { accountId, closedOn: '2027-03-01' },
      '2027-03-01',
    )
    expect({ waited: race.waited, free: race.free }).toEqual({ waited: 'blocked', free: true })
    expect(race.result).toMatchObject({ ok: true })
  })
})
