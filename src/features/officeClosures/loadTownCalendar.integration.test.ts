import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { officeClosures } from '@/db/schema'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeUser } from '@/test/factories'
import { XX_PACK } from '@/test/packs/xx'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let admin: string

beforeAll(async () => {
  setActivePackForTest(XX_PACK)
  handle = await makeTestDb()
  admin = await makeUser(handle.db, { role: 'admin' })
}, 240_000)
afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('loadTownCalendar', () => {
  it('includes removed rows so earlier periods keep their closures', async () => {
    await handle.db.insert(officeClosures).values({
      kind: 'one_off',
      closedOn: '2027-07-07',
      reason: 'Snow',
      addedOn: '2027-07-01',
      addedBy: admin,
      removedOn: '2027-07-03',
      removedBy: admin,
    })
    const cal = await loadTownCalendar(handle.db, signal)
    expect(cal.asOf(d('2027-07-02')).isHoliday(d('2027-07-07'))).toBe(true)
    expect(cal.asOf(d('2027-07-04')).isHoliday(d('2027-07-07'))).toBe(false)
    expect(cal.current.isHoliday(d('2027-07-07'))).toBe(false)
  })

  it('refuses a second active closure on the same day', async () => {
    const row = {
      kind: 'one_off' as const,
      closedOn: '2027-08-11',
      reason: 'Snow',
      addedOn: '2027-07-01',
      addedBy: admin,
    }
    await handle.db.insert(officeClosures).values(row)
    await expect(handle.db.insert(officeClosures).values(row)).rejects.toThrow()
  })

  it('refuses a one-off row without a date', async () => {
    await expect(
      handle.db
        .insert(officeClosures)
        .values({ kind: 'one_off', reason: 'Snow', addedOn: '2027-07-01', addedBy: admin }),
    ).rejects.toThrow()
  })
})
