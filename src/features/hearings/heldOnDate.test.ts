import { describe, expect, it } from 'vitest'
import { heldOnDateError } from '@/features/hearings/heldOnDate'
import type { ProceedingClassification } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate
const open = {} as ProceedingClassification
const bound = { hearingHeldOnNoticedDate: true } as ProceedingClassification

describe('the date a hearing may be recorded as held on', () => {
  it('refuses a date before the meeting for every classification', () => {
    expect(heldOnDateError(open, d('2027-04-14'), d('2027-04-15'))).toBe('before_meeting')
    expect(heldOnDateError(bound, d('2027-04-14'), d('2027-04-15'))).toBe('before_meeting')
    expect(heldOnDateError(undefined, d('2027-04-14'), d('2027-04-15'))).toBe('before_meeting')
  })

  it('lets a classification without the field record a later date', () => {
    expect(heldOnDateError(open, d('2027-04-20'), d('2027-04-15'))).toBeNull()
    expect(heldOnDateError(undefined, d('2027-04-20'), d('2027-04-15'))).toBeNull()
  })

  it('refuses a later date when the classification holds the hearing on its noticed date', () => {
    expect(heldOnDateError(bound, d('2027-04-16'), d('2027-04-15'))).toBe('after_meeting')
    expect(heldOnDateError(bound, d('2027-04-15'), d('2027-04-15'))).toBeNull()
  })
})
