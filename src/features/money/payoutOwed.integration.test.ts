import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  applications,
  ledgerEntries,
  projectParties,
  townPayablePayouts,
  townPayables,
} from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { closureLockFirst } from '@/test/caseLockRace'
import { makeTestDb, type TestDb } from '@/test/db'
import { at16, type LifecycleWorld, move, openSiteReview } from '@/test/lifecycleFixtures'
import { setupExtensionWorld } from '@/test/packs/xx/vocabulary/clockExtensionsWorld'
import { XX_PAYABLE_MOVES, XX_PAYABLES } from '@/test/packs/xx/vocabulary/refundsPayables'
import { postAction, submitPanelForm } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'
import { err, ok } from '@/types/result'

let handle: TestDb
let world: LifecycleWorld
let finance: Actor
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function openCase(pack: StatePack): Promise<void> {
  world = await setupExtensionWorld(handle.db, pack)
  finance = await staffActor(handle.db, 'finance')
  ref = await openSiteReview(handle.db, world, '2027-01-04')
  await move(handle.db, world, ref, 'take_up', {}, '2027-01-15')
}

async function owe(moveKey: string, day: string, entries: Record<string, string> = {}) {
  const sent = await submitPanelForm(
    handle.db,
    world.staff,
    ref,
    moveKey,
    { acted_on: day, ...entries },
    at16(day),
  )
  expect(sent).toMatchObject({ ok: true })
}

async function onlyPayable() {
  const rows = await handle.db.select().from(townPayables).where(eq(townPayables.caseId, ref.id))
  expect(rows).toHaveLength(1)
  return rows[0]!
}

async function caseParty() {
  const [app] = await handle.db.select().from(applications).where(eq(applications.id, ref.id))
  const [party] = await handle.db
    .select()
    .from(projectParties)
    .where(eq(projectParties.projectId, app?.projectId ?? ''))
  return party!
}

async function payOut(entries: Record<string, string>, day: string) {
  const { payOutAction } = await import('@/app/(staff)/staff/money/actions')
  return await postAction(
    handle.db,
    finance,
    payOutAction,
    { paidOn: day, method: 'check', reference: 'Check 2207', ...entries },
    at16(day),
  )
}

async function payouts() {
  return (await handle.db.select().from(townPayablePayouts)).map((p) => [
    p.cents,
    p.payeeName,
    p.ledgerEntryId === null ? null : 'ledger',
  ])
}

async function refunds() {
  return (
    await handle.db.select().from(ledgerEntries).where(eq(ledgerEntries.entryType, 'refund'))
  ).map((e) => [e.amountCents, e.reversesEntryId])
}

describe('paying out interest and a penalty the town owes', () => {
  beforeEach(async () => {
    await openCase(XX_PAYABLES)
  })

  it('pays interest accrued to the payout date to a party of the case, off the ledger', async () => {
    await owe(XX_PAYABLE_MOVES.interest, '2027-03-01')
    const payable = await onlyPayable()
    expect(payable).toMatchObject({
      kind: 'interest',
      principalCents: 10000,
      ledgerRefundableCents: 0,
      accruesFrom: '2027-03-01',
    })
    const party = await caseParty()
    expect(
      await payOut({ payableId: payable.id, payeePartyId: party.id }, '2027-06-01'),
    ).toMatchObject({ ok: true })
    expect(await payouts()).toEqual([[10227, party.name, null]])
    expect(await refunds()).toEqual([])
  })

  it('refuses a payee who is not a party of the case', async () => {
    await owe(XX_PAYABLE_MOVES.interest, '2027-03-01')
    const payable = await onlyPayable()
    const refused = { ok: false, error: 'Pay a party of this case.' }
    expect(
      await payOut(
        { payableId: payable.id, payeePartyId: '00000000-0000-4000-8000-000000000001' },
        '2027-06-01',
      ),
    ).toEqual(refused)
    expect(
      await payOut({ payableId: payable.id, payeeName: 'Someone Else' }, '2027-06-01'),
    ).toEqual(refused)
    expect(await payouts()).toEqual([])
  })

  it('pays a named payee when the pack lets anyone be paid for that kind', async () => {
    await owe(XX_PAYABLE_MOVES.penalty, '2027-03-01')
    const payable = await onlyPayable()
    expect(
      await payOut({ payableId: payable.id, payeeName: 'Quinn Assignee' }, '2027-03-11'),
    ).toMatchObject({ ok: true })
    expect(await payouts()).toEqual([[3000, 'Quinn Assignee', null]])
  })

  it('records a refund owed from the amount on the move', async () => {
    await owe(XX_PAYABLE_MOVES.refund, '2027-03-01', { owed: '50.00' })
    expect(await onlyPayable()).toMatchObject({
      kind: 'refund',
      principalCents: 5000,
      ledgerRefundableCents: 0,
      accruesFrom: null,
    })
  })

  it('waits for an office closure edit before it pays out', async () => {
    await owe(XX_PAYABLE_MOVES.interest, '2027-03-01')
    const payable = await onlyPayable()
    const party = await caseParty()
    const race = await closureLockFirst(handle.db, ref, async () => {
      const sent = await payOut({ payableId: payable.id, payeePartyId: party.id }, '2027-06-01')
      return sent.ok ? ok(sent) : err(sent.error)
    })
    expect({ waited: race.waited, free: race.free }).toEqual({ waited: 'blocked', free: true })
    expect(race.result).toMatchObject({ ok: true })
  })
})
