import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { adjustClock } from '@/features/clocks/adjustClock'
import { computeSubjectDue } from '@/features/clocks/subjectDue'
import { subjectDueOfClock } from '@/features/clocks/subjectDueOfClock'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { addOneOffClosure } from '@/features/officeClosures/changeClosures'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { loadPack } from '@/features/packs/loadPack'
import { setActivePackForTest } from '@/features/packs/registry'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import { makeTestDb, type TestDb } from '@/test/db'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { XX_PROMPTLY_PACK, XX_STATED_TIME_FIXTURE } from '@/test/packs/xx/promptlyRules'
import { staffActor } from '@/test/parcels'
import { promptlyRequest, statedTime } from '@/test/promptlyFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let staff: Actor
let clerk: Actor
let request: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(XX_PROMPTLY_PACK)
  staff = await staffActor(handle.db, 'admin')
  clerk = (await setupEnforcementWorld(handle.db)).staff
  request = await promptlyRequest(handle.db, clerk, d('2027-01-05'))
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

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

async function insertClockRaw(values: Partial<typeof clocks.$inferInsert>) {
  await handle.db.insert(clocks).values({
    caseKind: 'records_request',
    caseId: request.id,
    ruleKey: 'xx.rtk.response',
    ruleVersion: 1,
    packVersion: '1',
    startEvent: 'received',
    startDate: '2027-01-05',
    lengthUnit: 'days',
    lengthValue: 5,
    countingMethod: 'stored',
    computedDue: '2027-01-12',
    currentDue: '2027-01-12',
    source: 'pack_rule',
    ...values,
  })
}

describe('a clock with no due date', () => {
  it('refuses a clock with one due column set', async () => {
    await expect(
      insertClockRaw({
        lengthUnit: 'days',
        lengthValue: 5,
        computedDue: '2027-01-12',
        currentDue: null,
      }),
    ).rejects.toMatchObject({ cause: { constraint: 'clocks_due_shape_check' } })
  })

  it('creates the clock with no due and the town target', async () => {
    expect(await clockOf(request, 'xx.rtk.promptly')).toMatchObject({
      lengthUnit: 'none',
      lengthValue: null,
      computedDue: null,
      currentDue: null,
      targetDue: '2027-01-19',
      status: 'running',
    })
  })

  it('never marks it overdue', async () => {
    expect((await runJob(handle.db, clocksDailyJob, { today: d('2028-01-05') }, signal)).ok).toBe(
      true,
    )
    expect(await clockOf(request, 'xx.rtk.promptly')).toMatchObject({ status: 'running' })
  })

  it('refuses an extension', async () => {
    const clock = await clockOf(request, 'xx.rtk.promptly')
    const extended = await adjustClock(
      handle.db,
      staff,
      { clockId: clock.id, kind: 'extension', days: 10, reason: 'More time' },
      signal,
    )
    expect(extended).toMatchObject({ ok: false, error: 'no_due_date' })
  })

  it('leaves it alone when an office closure lands on the target', async () => {
    const closed = await addOneOffClosure(
      handle.db,
      staff,
      { closedOn: d('2027-01-19'), reason: 'Storm' },
      signal,
      new Date('2027-01-06T16:00:00Z'),
    )
    expect(closed.ok).toBe(true)
    expect(await clockOf(request, 'xx.rtk.promptly')).toMatchObject({
      currentDue: null,
      targetDue: '2027-01-19',
    })
  })
})

describe('a clock started on a stated date', () => {
  it('starts from the stated_due of its start event', async () => {
    await statedTime(handle.db, clerk, request, { on: d('2027-01-08'), statedDue: d('2027-02-15') })
    expect(await clockOf(request, 'xx.rtk.stated_time_fixture')).toMatchObject({
      lengthUnit: 'stated_date',
      lengthValue: null,
      computedDue: '2027-02-15',
      currentDue: '2027-02-15',
      startDate: '2027-01-08',
    })
  })

  it('refuses a stated_due that is not a full civil date', async () => {
    await expect(
      statedTime(handle.db, clerk, request, { on: d('2027-01-08'), statedDue: d('20270101') }),
    ).rejects.toThrow('A stated date clock needs a stated date')
    await expect(clockOf(request, 'xx.rtk.stated_time_fixture')).rejects.toThrow('no clock')
  })

  it('prints the snapshot today readers print, from the clock row', async () => {
    await statedTime(handle.db, clerk, request, { on: d('2027-01-08'), statedDue: d('2027-02-15') })
    const context = {
      calendar: await loadTownCalendar(handle.db, signal),
      packVersion: loadPack().version,
    }
    expect(
      subjectDueOfClock(
        await clockOf(request, 'xx.rtk.stated_time_fixture'),
        XX_STATED_TIME_FIXTURE,
      ),
    ).toEqual(
      computeSubjectDue(XX_STATED_TIME_FIXTURE, d('2027-01-08'), context, {
        statedDue: d('2027-02-15'),
      }),
    )
  })
})
