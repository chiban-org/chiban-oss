import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caseLinks, clocks, recordedInstruments } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { closureLockFirst } from '@/test/caseLockRace'
import { makeTestDb, type TestDb } from '@/test/db'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import {
  FORECLOSE_AFTER,
  LIEN_LIMITATION,
  LIEN_OF,
  XX_LIEN_PACK,
} from '@/test/packs/xx/vocabulary/finesLien'
import { dailyFine, fineCase } from '@/test/packs/xx/vocabulary/finesWorld'
import { submitPanelForm } from '@/test/panelForm'
import { err, ok } from '@/types/result'

const at = (day: string) => new Date(`${day}T16:00:00Z`)

let handle: TestDb
let staff: Actor
let fined: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(XX_LIEN_PACK)
  staff = (await setupEnforcementWorld(handle.db)).staff
  fined = await fineCase(handle.db, staff, at('2027-01-04'))
  await dailyFine(handle.db, fined, staff, {
    perDayCents: 2500,
    accruesFrom: '2027-02-01',
    accruesUntil: '2027-02-10',
  })
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function recordLien() {
  return submitPanelForm(
    handle.db,
    staff,
    fined,
    'record_lien',
    { acted_on: '2027-03-01', book: '412', page: '77' },
    at('2027-03-01'),
  )
}

async function lienOf(): Promise<CaseRef> {
  const [link] = await handle.db
    .select({ id: caseLinks.fromId })
    .from(caseLinks)
    .where(
      and(
        eq(caseLinks.linkKind, LIEN_OF),
        eq(caseLinks.toKind, 'enforcement_case'),
        eq(caseLinks.toId, fined.id),
      ),
    )
  return { kind: 'recorded_instrument', id: link?.id ?? '' }
}

async function dueOf(lien: CaseRef, rule: string): Promise<string | null | undefined> {
  const [clock] = await handle.db
    .select({ due: clocks.currentDue })
    .from(clocks)
    .where(
      and(eq(clocks.caseKind, lien.kind), eq(clocks.caseId, lien.id), eq(clocks.ruleKey, rule)),
    )
  return clock?.due
}

function foreclose(lien: CaseRef, day: string) {
  return submitPanelForm(handle.db, staff, lien, 'foreclose', { acted_on: day }, at(day))
}

describe('a lien recorded from an accrued fine', () => {
  it('opens a linked lien case with its own foreclosure and limitation clocks', async () => {
    expect(await recordLien()).toMatchObject({ ok: true })
    const lien = await lienOf()
    const [row] = await handle.db
      .select()
      .from(recordedInstruments)
      .where(eq(recordedInstruments.id, lien.id))
    expect(row).toMatchObject({
      instrumentKind: 'lien',
      recordedOn: '2027-03-01',
      amountCents: 25000,
      book: '412',
      page: '77',
      state: 'recorded',
    })
    expect(await dueOf(lien, FORECLOSE_AFTER)).toBe('2027-06-01')
    expect(await dueOf(lien, LIEN_LIMITATION)).toBe('2047-03-01')
    expect(await foreclose(lien, '2027-05-20')).toEqual({
      ok: false,
      error: 'The Wait before foreclosing a lien deadline has passed.',
    })
    expect(await foreclose(lien, '2027-06-02')).toMatchObject({ ok: true })
    const [moved] = await handle.db
      .select({ state: recordedInstruments.state })
      .from(recordedInstruments)
      .where(eq(recordedInstruments.id, lien.id))
    expect(moved?.state).toBe('foreclosing')
  })

  it('records a lien for an amount stated on the form', async () => {
    const stated = (amount: string) =>
      submitPanelForm(
        handle.db,
        staff,
        fined,
        'record_stated_lien',
        { acted_on: '2027-03-01', book: '412', page: '78', amount },
        at('2027-03-01'),
      )
    expect(await stated('ten dollars')).toEqual({
      ok: false,
      error: 'The recorded amount must be an amount in dollars and cents.',
    })
    expect(await stated('120.50')).toMatchObject({ ok: true })
    const [row] = await handle.db
      .select({ amountCents: recordedInstruments.amountCents })
      .from(recordedInstruments)
      .where(eq(recordedInstruments.id, (await lienOf()).id))
    expect(row?.amountCents).toBe(12050)
  })

  it('refuses a lien for the fine due on a case with nothing due', async () => {
    const unfined = await fineCase(handle.db, staff, at('2027-01-04'))
    expect(
      await submitPanelForm(
        handle.db,
        staff,
        unfined,
        'record_lien',
        { acted_on: '2027-03-01', book: '412', page: '79' },
        at('2027-03-01'),
      ),
    ).toEqual({ ok: false, error: 'The case has no fine due to record.' })
  })

  it('waits for an office closure edit before it locks the fined case', async () => {
    const { waited, free, result } = await closureLockFirst(handle.db, fined, async () => {
      const recorded = await recordLien()
      return recorded.ok ? ok(recorded.message) : err(recorded.error)
    })
    expect(result).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})
