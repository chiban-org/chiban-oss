import { describe, expect, it } from 'vitest'
import { computeSubjectDue } from '@/features/clocks/subjectDue'
import { buildTownCalendar } from '@/features/clocks/townCalendar'
import { XX_COUNTING, xxHolidays } from '@/test/packs/xx/calendar'
import { XX_CITATION_CLOCKS } from '@/test/packs/xx/citation'
import type { CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate
const APPEAL = XX_CITATION_CLOCKS.find((c) => c.key === 'xx.enf.citation_appeal')
const calendar = buildTownCalendar({ holidays: xxHolidays, counting: XX_COUNTING }, [
  { kind: 'one_off', closedOn: d('2027-05-13'), reason: 'Storm', removedOn: null },
])
const ctx = { calendar, packVersion: 'test' }

function appealDue(orderOn: string, relief?: false) {
  if (APPEAL === undefined) throw new Error('no appeal clock')
  return computeSubjectDue(
    APPEAL,
    d(orderOn),
    ctx,
    relief === false ? { officeClosureRelief: false } : undefined,
  ).due
}

describe('a period filed outside the town office', () => {
  it('ignores a town closure on its last day', () => {
    expect(appealDue('2027-04-13')).toBe('2027-05-14')
    expect(appealDue('2027-04-13', false)).toBe('2027-05-13')
  })

  it('still rolls past a legal holiday on its last day', () => {
    expect(appealDue('2027-02-01', false)).toBe('2027-03-04')
  })
})
