import { describe, expect, it } from 'vitest'
import { movedClock } from '@/features/officeClosures/movedClock'
import { nhClockRule, nhClosing, zbaRehearingRow } from '@/test/clockRow'
import type { CivilDate } from '@/types/civilDate'

const zbaRehearing = nhClockRule('nh.appeal.zba_rehearing')
const today = '2027-01-20' as CivilDate

describe('movedClock on a staff-adjusted due', () => {
  it('leaves an adjusted Saturday due alone when the closure is on an unrelated day', () => {
    const clock = zbaRehearingRow('2027-02-05', '2027-02-13')
    expect(movedClock(clock, zbaRehearing, nhClosing(['2027-08-10']), today)).toBe(null)
  })
})
