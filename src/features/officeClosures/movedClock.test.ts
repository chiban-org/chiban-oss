import { describe, expect, it } from 'vitest'
import type { ClockRow } from '@/features/clocks/adjustClock'
import { buildTownCalendar } from '@/features/clocks/townCalendar'
import { movedClock } from '@/features/officeClosures/movedClock'
import { ruleByKey } from '@/features/packs/loadPack'
import { packById } from '@/features/packs/registry'
import { type ClockRule, PackManifestSchema } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate
const nh = packById('nh')
const manifest = PackManifestSchema.parse(nh.manifest)

function clockRule(key: string): ClockRule {
  const rule = ruleByKey(manifest, key)
  if (rule.kind !== 'clock') throw new Error('not a clock')
  return rule
}

const rtkResponse = clockRule('nh.rtk.response')
const zbaRehearing = clockRule('nh.appeal.zba_rehearing')

function closedOn(day: string) {
  return buildTownCalendar(nh, [
    { kind: 'one_off', closedOn: d(day), reason: 'Storm', removedOn: null },
  ])
}

function row(overrides: Partial<ClockRow>): ClockRow {
  return {
    id: 'clock-1',
    applicationId: 'application-1',
    ruleKey: 'nh.rtk.response',
    ruleVersion: 1,
    packVersion: '1',
    startEvent: 'records_request_received',
    startDate: '2027-07-01',
    lengthValue: 5,
    lengthUnit: 'business_days',
    countingMethod: 'stored',
    computedDue: '2027-07-09',
    currentDue: '2027-07-09',
    rolledFrom: null,
    status: 'running',
    metOn: null,
    source: 'pack_rule',
    replacedDue: null,
    supersededBy: null,
    supersededReason: null,
    createdAt: new Date('2027-07-01T00:00:00Z'),
    ...overrides,
  }
}

const rtk = {
  ruleKey: 'nh.rtk.response',
  startDate: '2027-07-01',
  lengthUnit: 'business_days',
  lengthValue: 5,
  computedDue: '2027-07-09',
  currentDue: '2027-07-09',
  status: 'running',
} as const

describe('movedClock', () => {
  it('never lowers the stored computed due when a closure was added, removed, then a closure lands on the adjusted due', () => {
    const clock = row({
      ruleKey: 'nh.appeal.zba_rehearing',
      startDate: '2027-01-06',
      lengthUnit: 'days',
      lengthValue: 30,
      computedDue: '2027-02-08',
      currentDue: '2027-02-16',
      rolledFrom: '2027-02-05',
      countingMethod: 'stored counting',
      status: 'running',
    })
    expect(movedClock(clock, zbaRehearing, closedOn('2027-02-16'), d('2027-01-20'))).toEqual({
      computedDue: '2027-02-08',
      currentDue: '2027-02-17',
      rolledFrom: '2027-02-05',
      countingMethod: 'stored counting',
      status: 'running',
    })
  })

  it('an adjusted due on a newly closed day rolls to the next open day while the base due stays', () => {
    const clock = row({
      ruleKey: 'nh.appeal.zba_rehearing',
      startDate: '2027-01-06',
      lengthUnit: 'days',
      lengthValue: 30,
      computedDue: '2027-02-05',
      currentDue: '2027-02-12',
      status: 'running',
    })
    expect(movedClock(clock, zbaRehearing, closedOn('2027-02-12'), d('2027-01-20'))).toMatchObject({
      computedDue: '2027-02-05',
      currentDue: '2027-02-16',
      status: 'running',
    })
  })

  it('a filing window due on a newly closed Friday moves to Monday', () => {
    const clock = row({
      ruleKey: 'nh.appeal.zba_rehearing',
      startDate: '2027-01-06',
      lengthUnit: 'days',
      lengthValue: 30,
      computedDue: '2027-02-05',
      currentDue: '2027-02-05',
      status: 'running',
    })
    expect(movedClock(clock, zbaRehearing, closedOn('2027-02-05'), d('2027-01-20'))).toMatchObject({
      computedDue: '2027-02-08',
      currentDue: '2027-02-08',
      rolledFrom: '2027-02-05',
      status: 'running',
    })
  })

  it('a business-day clock spanning the closure moves by one business day', () => {
    expect(
      movedClock(row(rtk), rtkResponse, closedOn('2027-07-07'), d('2027-07-02'))?.currentDue,
    ).toBe('2027-07-12')
  })

  it('an extended clock keeps its extension on top of the move', () => {
    expect(
      movedClock(
        row({ ...rtk, currentDue: '2027-07-19' }),
        rtkResponse,
        closedOn('2027-07-07'),
        d('2027-07-02'),
      )?.currentDue,
    ).toBe('2027-07-22')
  })

  it('a calendar-day action deadline does not move under the NH policy', () => {
    const clock = row({
      ...rtk,
      lengthUnit: 'days',
      lengthValue: 30,
      startDate: '2027-01-06',
      computedDue: '2027-02-05',
      currentDue: '2027-02-05',
    })
    expect(
      movedClock(
        clock,
        { ...rtkResponse, length: { unit: 'days', value: 30 } },
        closedOn('2027-02-05'),
        d('2027-01-20'),
      ),
    ).toBeNull()
  })

  it('an overdue clock whose new due is today or later runs again', () => {
    expect(
      movedClock(
        row({ ...rtk, status: 'overdue' }),
        rtkResponse,
        closedOn('2027-07-09'),
        d('2027-07-12'),
      )?.status,
    ).toBe('running')
  })

  it('returns nothing when the closure falls after the due date', () => {
    expect(movedClock(row(rtk), rtkResponse, closedOn('2027-07-14'), d('2027-07-02'))).toBeNull()
  })

  it('a shifted due that lands on a weekend rolls to the next open day', () => {
    const clock = row({
      ruleKey: 'nh.appeal.zba_rehearing',
      startDate: '2027-01-06',
      lengthUnit: 'days',
      lengthValue: 30,
      computedDue: '2027-02-05',
      currentDue: '2027-03-03',
    })
    expect(
      movedClock(clock, zbaRehearing, closedOn('2027-02-05'), d('2027-01-20'))?.currentDue,
    ).toBe('2027-03-08')
  })

  it('a shifted due that lands on a legal holiday rolls past it', () => {
    const clock = row({
      ruleKey: 'nh.appeal.zba_rehearing',
      startDate: '2027-01-06',
      lengthUnit: 'days',
      lengthValue: 30,
      computedDue: '2027-02-05',
      currentDue: '2027-02-12',
    })
    expect(
      movedClock(clock, zbaRehearing, closedOn('2027-02-05'), d('2027-01-20'))?.currentDue,
    ).toBe('2027-02-16')
  })

  it('a closure in force at the start but since removed still closes its day for the roll', () => {
    const calendar = buildTownCalendar(nh, [
      { kind: 'one_off', closedOn: d('2027-02-05'), reason: 'Storm', removedOn: null },
      { kind: 'one_off', closedOn: d('2027-03-08'), reason: 'Flood', removedOn: d('2027-03-01') },
    ])
    const clock = row({
      ruleKey: 'nh.appeal.zba_rehearing',
      startDate: '2027-01-06',
      lengthUnit: 'days',
      lengthValue: 30,
      computedDue: '2027-02-05',
      currentDue: '2027-03-03',
    })
    expect(movedClock(clock, zbaRehearing, calendar, d('2027-01-20'))?.currentDue).toBe(
      '2027-03-09',
    )
  })

  it('an overdue clock whose new due is still before today stays overdue', () => {
    expect(
      movedClock(
        row({ ...rtk, status: 'overdue' }),
        rtkResponse,
        closedOn('2027-07-07'),
        d('2027-07-20'),
      )?.status,
    ).toBe('overdue')
  })
})
