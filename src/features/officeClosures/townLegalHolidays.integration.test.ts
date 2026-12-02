import { KY_PACK } from '@packs/ky'
import { NH_PACK } from '@packs/nh'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { auditLog, officeClosures } from '@/db/schema'
import { computeDue } from '@/features/clocks/computeDue'
import { addOneOffClosure, type ClosureError } from '@/features/officeClosures/changeClosures'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { addTownLegalHoliday } from '@/features/officeClosures/townLegalHolidays'
import { setActivePackForTest } from '@/features/packs/registry'
import { type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'
import { err } from '@/types/result'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const NOW = new Date('2027-11-01T12:00:00Z')
const PROCLAIMED = {
  closedOn: d('2027-11-26'),
  reason: 'Day of thanksgiving proclaimed by the Governor',
  closesBooking: true,
}
let handle: TestDb
let world: PermitWorld

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
})
beforeEach(async () => {
  await handle.db.delete(officeClosures)
  setActivePackForTest(KY_PACK)
})
afterEach(() => {
  setActivePackForTest(null)
})
afterAll(async () => {
  await handle.drop()
})

async function dueFrom(start: string, days: number): Promise<string> {
  const calendar = await loadTownCalendar(handle.db, signal)
  return computeDue({
    start: d(start),
    length: { unit: 'business_days', value: days },
    direction: 'after',
    clockType: 'action_due',
    holidays: calendar.current,
    policy: calendar.policy,
  }).due
}

describe('a town legal holiday', () => {
  it('skips and rolls a town legal holiday like a statutory one', async () => {
    expect(await dueFrom('2027-11-22', 5)).toBe('2027-11-30')
    const added = await addTownLegalHoliday(handle.db, world.admin, PROCLAIMED, signal, NOW)
    expect(added.ok).toBe(true)
    expect(await dueFrom('2027-11-22', 5)).toBe('2027-12-01')
  })

  it('refuses a town legal holiday under NH', async () => {
    setActivePackForTest(NH_PACK)
    expect(await addTownLegalHoliday(handle.db, world.admin, PROCLAIMED, signal, NOW)).toEqual(
      err('no_legal_holidays' satisfies ClosureError),
    )
  })

  it('refuses a day that is already a legal holiday and a day that is already added', async () => {
    const onThanksgiving = { ...PROCLAIMED, closedOn: d('2027-11-25') }
    expect(await addTownLegalHoliday(handle.db, world.admin, onThanksgiving, signal, NOW)).toEqual(
      err('already_closed'),
    )
    expect((await addTownLegalHoliday(handle.db, world.admin, PROCLAIMED, signal, NOW)).ok).toBe(
      true,
    )
    expect(await addTownLegalHoliday(handle.db, world.admin, PROCLAIMED, signal, NOW)).toEqual(
      err('already_closed'),
    )
    expect(
      await addOneOffClosure(
        handle.db,
        world.admin,
        { closedOn: d('2027-11-26'), reason: 'Snow' },
        signal,
        NOW,
      ),
    ).toEqual(err('already_closed'))
  })

  it('needs a reason and the config.edit capability, and writes an audit row', async () => {
    expect(
      await addTownLegalHoliday(
        handle.db,
        world.admin,
        { ...PROCLAIMED, reason: ' ' },
        signal,
        NOW,
      ),
    ).toEqual(err('reason_required'))
    const stranger = await staffActor(handle.db, 'applicant')
    expect(await addTownLegalHoliday(handle.db, stranger, PROCLAIMED, signal, NOW)).toEqual(
      err('forbidden'),
    )
    await addTownLegalHoliday(handle.db, world.admin, PROCLAIMED, signal, NOW)
    const actions = (await handle.db.select().from(auditLog)).map((row) => row.action)
    expect(actions).toContain('town_legal_holiday.added')
  })
})
