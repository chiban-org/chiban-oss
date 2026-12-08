import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { addOneOffClosure } from '@/features/officeClosures/changeClosures'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ClockRule, StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import {
  recordsVocabularyWith,
  XX_RECORDS_VOCABULARY,
  XX_RTK_RESPONSE_DAYS,
} from '@/test/packs/xx/recordsVocabulary'
import { staffActor } from '@/test/parcels'
import { boundRecordsLifecycle, requestOn } from '@/test/promptlyFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const RESPONSE_DAYS = XX_RTK_RESPONSE_DAYS.key
let handle: TestDb
let admin: Actor
let clerk: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  admin = await staffActor(handle.db, 'admin')
  clerk = (await setupEnforcementWorld(handle.db)).staff
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function bindingPack(pack: StatePack, rules: readonly string[]): StatePack {
  const lifecycle = boundRecordsLifecycle('xx.records_counted', rules)
  const m = pack.manifest
  return { ...pack, manifest: { ...m, lifecycles: [...(m.lifecycles ?? []), lifecycle] } }
}

async function xxRequestBound(rules: readonly (string | ClockRule)[], receivedOn: string) {
  const given = rules.flatMap((r) => (typeof r === 'string' ? [] : [r]))
  const base = given.length === 0 ? XX_RECORDS_VOCABULARY : recordsVocabularyWith(given)
  const keys = rules.map((r) => (typeof r === 'string' ? r : r.key))
  const pack = bindingPack(base, keys)
  setActivePackForTest(pack)
  const lifecycle = pack.manifest.lifecycles?.at(-1)
  if (lifecycle === undefined) throw new Error('no lifecycle')
  return await requestOn(handle.db, clerk, lifecycle, d(receivedOn))
}

async function clockOf(ref: CaseRef, ruleKey: string) {
  const [row] = await handle.db
    .select()
    .from(clocks)
    .where(
      and(eq(clocks.caseKind, ref.kind), eq(clocks.caseId, ref.id), eq(clocks.ruleKey, ruleKey)),
    )
  if (row === undefined) throw new Error(`no clock ${ruleKey}`)
  return row
}

describe('a counting profile per clock', () => {
  it('counts a short period in calendar days under the profile and rolls the Sunday', async () => {
    const request = await xxRequestBound([RESPONSE_DAYS], '2027-01-05')
    expect(await clockOf(request, RESPONSE_DAYS)).toMatchObject({
      currentDue: '2027-01-11',
      rolledFrom: '2027-01-10',
      countingProfile: 'xx.records_calendar',
    })
  })

  it('counts the same length in business days under the pack policy', async () => {
    const request = await xxRequestBound(
      [{ ...XX_RTK_RESPONSE_DAYS, countingProfile: undefined }],
      '2027-01-05',
    )
    expect(await clockOf(request, RESPONSE_DAYS)).toMatchObject({
      currentDue: '2027-01-12',
      countingProfile: null,
    })
  })

  it('recomputes an office closure with the profile stored on the clock', async () => {
    const request = await xxRequestBound([RESPONSE_DAYS], '2027-01-05')
    const closed = await addOneOffClosure(
      handle.db,
      admin,
      { closedOn: d('2027-01-11'), reason: 'Storm' },
      signal,
      new Date('2027-01-06T16:00:00Z'),
    )
    expect(closed.ok).toBe(true)
    expect(await clockOf(request, RESPONSE_DAYS)).toMatchObject({ currentDue: '2027-01-12' })
  })

  it('describes the profile in the counting method', async () => {
    const request = await xxRequestBound([RESPONSE_DAYS], '2027-01-05')
    expect((await clockOf(request, RESPONSE_DAYS)).countingMethod).toContain(
      'Vellmora Records Act 2',
    )
  })
})
