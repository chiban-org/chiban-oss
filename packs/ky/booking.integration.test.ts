import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { computeDue } from '@/features/clocks/computeDue'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import type { CivilDate } from '@/types/civilDate'
import { KY_PACK } from './index'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb

beforeAll(async () => {
  handle = await makeTestDb()
})
afterEach(() => {
  setActivePackForTest(null)
})
afterAll(async () => {
  await handle.drop()
})

describe('Kentucky legal holidays and booking', () => {
  it('still counts Robert E. Lee Day for a records request due date and leaves it open for booking by default', async () => {
    setActivePackForTest(KY_PACK)
    const calendar = await loadTownCalendar(handle.db, signal)
    const due = computeDue({
      start: d('2027-01-15'),
      length: { unit: 'business_days', value: 5 },
      direction: 'after',
      clockType: 'action_due',
      holidays: calendar.current,
      policy: calendar.policy,
    })
    expect(due.due).toBe('2027-01-26')
    expect(calendar.current.isHoliday(d('2027-01-19'))).toBe(true)
    expect(calendar.current.closedForBooking(d('2027-01-19'))).toBe(false)
  })
})
