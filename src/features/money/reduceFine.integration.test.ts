import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caseHolds, enforcementFines } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { fineBalance } from '@/features/enforcement/fines'
import { fineDueCents } from '@/features/ledger/fineDue'
import { postEntry } from '@/features/ledger/postEntry'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { FINE_STAY, XX_FINES_PACK } from '@/test/packs/xx/vocabulary/finesPack'
import { dailyFine, fineCase } from '@/test/packs/xx/vocabulary/finesWorld'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const at = (day: string) => new Date(`${day}T16:00:00Z`)
const d = (s: string) => s as CivilDate

let handle: TestDb
let staff: Actor
let ref: CaseRef
let fineId: string

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(XX_FINES_PACK)
  staff = (await setupEnforcementWorld(handle.db)).staff
  ref = await fineCase(handle.db, staff, at('2027-01-04'))
  fineId = await dailyFine(handle.db, ref, staff, {
    perDayCents: 2500,
    accruesFrom: '2027-02-01',
  })
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function pay(amountCents: number) {
  return await handle.db.transaction((tx) =>
    postEntry(
      tx,
      {
        entryType: 'payment',
        method: 'cash',
        amountCents,
        postedAt: at('2027-02-16'),
        payerName: 'Pat Owner',
        actor: { kind: 'user', userId: staff.userId },
        allocations: [{ targetKind: 'fine', fineId, amountCents }],
      },
      signal,
    ),
  )
}

function vote(reducedTo: string, on: CaseRef = ref) {
  return submitPanelForm(
    handle.db,
    staff,
    on,
    'reduce_fine_vote',
    {
      outcome: 'reduced',
      voted_on: '2027-02-15',
      motion: 'Reduce the fine',
      votes_for: '3',
      votes_against: '0',
      votes_abstain: '0',
      votes_recused: '0',
      reduced_to: reducedTo,
    },
    at('2027-02-15'),
  )
}

describe('a fine that accrues by day', () => {
  it('is due by the day through the as-of date', async () => {
    expect(await fineDueCents(handle.db, fineId, d('2027-02-10'))).toBe(25000)
  })

  it('skips the days a hold that pauses fine accrual was in place', async () => {
    await handle.db.insert(caseHolds).values({
      caseKind: 'enforcement_case',
      caseId: ref.id,
      holdKind: FINE_STAY,
      sourceKind: 'enforcement_case',
      sourceId: ref.id,
      placedOn: '2027-02-05',
      releasedOn: '2027-02-08',
    })
    expect(await fineDueCents(handle.db, fineId, d('2027-02-10'))).toBe(17500)
  })

  it('is reduced by a board vote, and a payment above the reduced amount is refused', async () => {
    expect(await vote('100.00')).toMatchObject({ ok: true })
    const [row] = await handle.db
      .select()
      .from(enforcementFines)
      .where(eq(enforcementFines.id, fineId))
    expect(row).toMatchObject({ reducedToCents: 10000, accruesUntil: '2027-02-15' })
    expect(row?.reducedByTransitionId).not.toBeNull()
    expect(await fineDueCents(handle.db, fineId, d('2027-03-01'))).toBe(10000)
    expect(await pay(10001)).toEqual({ ok: false, error: 'over_allocated' })
    expect(await pay(10000)).toMatchObject({ ok: true })
    expect(await fineDueCents(handle.db, fineId, d('2027-03-01'))).toBe(0)
  })

  it('refuses a reduction above what accrued by the date of the vote', async () => {
    expect(await vote('400.00')).toEqual({
      ok: false,
      error: 'The reduced fine is more than the $375.00 accrued by the date of the vote.',
    })
  })

  it('refuses a vote on a case with no fine accruing by the day', async () => {
    const unfined = await fineCase(handle.db, staff, at('2027-01-04'))
    expect(await vote('100.00', unfined)).toEqual({
      ok: false,
      error: 'The case has no fine accruing by the day to reduce.',
    })
  })

  it('reads a fine as of the town today when no date is given', async () => {
    const closed = await dailyFine(handle.db, ref, staff, {
      perDayCents: 2500,
      accruesFrom: '2026-02-01',
      accruesUntil: '2026-02-10',
    })
    const payClosed = (amountCents: number) =>
      handle.db.transaction((tx) =>
        postEntry(
          tx,
          {
            entryType: 'payment',
            method: 'cash',
            amountCents,
            postedAt: at('2026-03-02'),
            payerName: 'Pat Owner',
            actor: { kind: 'user', userId: staff.userId },
            allocations: [{ targetKind: 'fine', fineId: closed, amountCents }],
          },
          signal,
        ),
      )
    expect(await payClosed(25001)).toEqual({ ok: false, error: 'over_allocated' })
    expect(await payClosed(10000)).toMatchObject({ ok: true })
    expect(await fineBalance(handle.db, closed, signal)).toEqual({
      imposedCents: 25000,
      paidCents: 10000,
      dueCents: 15000,
    })
  })

  it('counts a reduced fine as imposed at its reduced amount', async () => {
    expect(await vote('100.00')).toMatchObject({ ok: true })
    expect(await fineBalance(handle.db, fineId, signal)).toEqual({
      imposedCents: 10000,
      paidCents: 0,
      dueCents: 10000,
    })
  })

  it('refuses a reduced amount that is not money', async () => {
    expect(await vote('ten dollars')).toEqual({
      ok: false,
      error: 'The reduced fine must be an amount in dollars and cents.',
    })
  })
})
