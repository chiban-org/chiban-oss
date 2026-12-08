import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { caseDisclosures, enforcementCases } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { CASE_KIND_HOOKS } from '@/features/lifecycle/kinds/registry'
import { setActivePackForTest } from '@/features/packs/registry'
import { closureLockFirst } from '@/test/caseLockRace'
import { makeTestDb, type TestDb } from '@/test/db'
import { moveDisclosureCase, openDisclosureCase } from '@/test/disclosureFixtures'
import { runClocksDaily } from '@/test/lifecycleFixtures'
import { insertFixtureCase, lifecycleKindFixture } from '@/test/lifecycleKindFixtures'
import { XX_PACK } from '@/test/packs/xx'
import { XX_CASE_DISCLOSURE } from '@/test/packs/xx/disclosure'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'
import { err } from '@/types/result'
import { clearedFieldsOf } from './clearedFields'
import { disclosedSql } from './disclosedSql'
import { disclosureOf } from './disclosureOf'
import { recordDisclosure } from './overrides'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const at = (s: string) => new Date(`${s}T16:00:00Z`)
let handle: TestDb
let ref: CaseRef
const closeNotPursued = {
  transitionKey: 'close_not_pursued',
  day: '2027-03-01',
  expectedRowVersion: 2,
}

beforeEach(async () => {
  handle = await makeTestDb()
  ref = await openDisclosureCase(handle.db, '2027-01-15')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function override(disclosed: boolean, ground: string, day = '2027-03-02') {
  const staff = await staffActor(handle.db, 'staff')
  return await handle.db.transaction((tx) =>
    recordDisclosure(
      tx,
      staff,
      { case: ref, disclosed, ground, decidedOn: d(day) },
      signal,
      at(day),
    ),
  )
}

async function disclosedIds(): Promise<string[]> {
  const rows = await handle.db
    .select({ id: enforcementCases.id })
    .from(enforcementCases)
    .where(disclosedSql('enforcement_case', enforcementCases.id))
  return rows.map((r) => r.id)
}

describe('disclosure of a case', () => {
  it('is not disclosable while the investigation is active', async () =>
    expect(await disclosureOf(handle.db, ref, signal)).toEqual({
      disclosable: false,
      source: 'rule',
      ground: null,
      citation: XX_CASE_DISCLOSURE.citation,
    }))

  it('becomes disclosable when the investigation is closed as not pursued', async () => {
    expect(await moveDisclosureCase(handle.db, ref, closeNotPursued)).toMatchObject({
      ok: true,
    })
    expect((await disclosureOf(handle.db, ref, signal)).disclosable).toBe(true)
  })

  it('becomes disclosable once the limitation clock has run', async () => {
    await runClocksDaily(handle.db, '2027-07-16')
    expect((await disclosureOf(handle.db, ref, signal)).disclosable).toBe(true)
    expect(await disclosedIds()).toEqual([ref.id])
  })

  it('lets an override with a ground beat the rule', async () => {
    await moveDisclosureCase(handle.db, ref, closeNotPursued)
    expect(await override(false, 'Pending criminal referral')).toMatchObject({ ok: true })
    expect(await disclosureOf(handle.db, ref, signal)).toMatchObject({
      disclosable: false,
      source: 'override',
      ground: 'Pending criminal referral',
    })
    expect(await disclosedIds()).toEqual([])
  })

  it('supersedes the live override when a new one is recorded', async () => {
    await handle.db
      .update(enforcementCases)
      .set({ publicSummary: 'A shed built without a permit.' })
      .where(eq(enforcementCases.id, ref.id))
    await override(false, 'Pending criminal referral')
    await override(true, 'Referral closed', '2027-03-09')
    expect(await disclosureOf(handle.db, ref, signal)).toMatchObject({
      disclosable: true,
      source: 'override',
      ground: 'Referral closed',
    })
    const rows = await handle.db
      .select()
      .from(caseDisclosures)
      .where(eq(caseDisclosures.caseId, ref.id))
    expect(rows.filter((r) => r.source === 'override' && r.supersededAt === null)).toHaveLength(1)
  })

  it('writes a rule row only when the result changes', async () => {
    await moveDisclosureCase(handle.db, ref, closeNotPursued)
    await runClocksDaily(handle.db, '2027-07-16')
    const rows = await handle.db
      .select()
      .from(caseDisclosures)
      .where(and(eq(caseDisclosures.caseId, ref.id), eq(caseDisclosures.source, 'rule')))
    expect(rows).toEqual([expect.objectContaining({ disclosed: true, decidedOn: '2027-03-01' })])
  })

  it('runs the kind check before an override to disclose but not before one to withhold', async () => {
    const hook = CASE_KIND_HOOKS.enforcement_case
    if (hook === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no hook')
    const kept = hook.beforeDisclose
    hook.beforeDisclose = () => Promise.resolve(err('summary_missing'))
    try {
      expect(await override(true, 'Board vote')).toMatchObject({
        ok: false,
        error: 'summary_missing',
      })
      expect(await override(false, 'Pending referral')).toMatchObject({ ok: true })
    } finally {
      hook.beforeDisclose = kept
    }
  })

  it('refuses an override without a ground', async () => {
    expect(await override(true, ' ')).toMatchObject({ ok: false, error: 'ground_required' })
  })

  it('refuses an override from someone without the capability', async () => {
    const outsider = await staffActor(handle.db, 'applicant')
    const refused = await handle.db.transaction((tx) =>
      recordDisclosure(
        tx,
        outsider,
        { case: ref, disclosed: true, ground: 'Board vote', decidedOn: d('2027-03-02') },
        signal,
        at('2027-03-02'),
      ),
    )
    expect(refused).toMatchObject({ ok: false, error: 'forbidden' })
  })

  it('filters a list in SQL by the stored result', async () => {
    expect(await disclosedIds()).toEqual([])
    await moveDisclosureCase(handle.db, ref, closeNotPursued)
    expect(await disclosedIds()).toEqual([ref.id])
  })

  it('reads no rule as not disclosable without an override', async () => {
    setActivePackForTest(XX_PACK)
    const plain = await insertFixtureCase(handle.db, lifecycleKindFixture('enforcement_case'))
    expect(await disclosureOf(handle.db, plain, signal)).toMatchObject({
      disclosable: false,
      source: 'none',
    })
  })

  it('shows no fields to an audience when the kind clears none', async () => {
    const hook = CASE_KIND_HOOKS.enforcement_case
    if (hook === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no hook')
    const kept = hook.clearedFields
    hook.clearedFields = undefined
    try {
      expect(await clearedFieldsOf(handle.db, ref, 'public', signal)).toEqual({})
    } finally {
      hook.clearedFields = kept
    }
  })

  it('waits for an office closure edit before it locks the case', async () => {
    const staff = await staffActor(handle.db, 'staff')
    const { waited, free, result } = await closureLockFirst(handle.db, ref, () =>
      handle.db.transaction((t) =>
        recordDisclosure(
          t,
          staff,
          { case: ref, disclosed: false, ground: 'Pending referral', decidedOn: d('2027-03-02') },
          signal,
          at('2027-03-02'),
        ),
      ),
    )
    expect(result).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})
