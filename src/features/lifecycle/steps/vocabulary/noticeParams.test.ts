import { describe, expect, it } from 'vitest'
import type { CivilDate } from '@/types/civilDate'
import { noticeProblem } from './noticeParams'

const d = (s: string) => s as CivilDate
const two = {
  publications: {
    count: 2,
    minDaysApart: 7,
    lastAtLeastDaysBefore: { event: 'xx.hearing_scheduled', days: 7 },
  },
}
const hearing = { 'xx.hearing_scheduled': d('2027-03-15') }

describe('notice publications and posting (Vellmora Notice Act 3)', () => {
  it('accepts two publications a week apart a week before the hearing', () =>
    expect(noticeProblem(two, { published_on: '2027-03-01\n2027-03-08' }, hearing)).toBeNull())

  it('refuses publications too close together or too late', () => {
    expect(noticeProblem(two, { published_on: '2027-03-01\n2027-03-05' }, hearing)).toBe(
      'publications_too_close',
    )
    expect(noticeProblem(two, { published_on: '2027-03-01\n2027-03-09' }, hearing)).toBe(
      'publication_too_late',
    )
  })

  it('refuses the wrong number of dates, dates out of order and a date that is not one', () => {
    expect(noticeProblem(two, { published_on: '2027-03-01' }, hearing)).toBe('publications_count')
    expect(noticeProblem(two, { published_on: '2027-03-08\n2027-03-01' }, hearing)).toBe(
      'publications_too_close',
    )
    expect(noticeProblem(two, { published_on: '2027-03-01\nMarch 8' }, hearing)).toBe(
      'publication_date_invalid',
    )
  })

  it('refuses a posting outside the window after issuance', () => {
    const posting = { postIssuance: { after: 'issued', withinDays: 10 } }
    expect(noticeProblem(posting, { given_on: '2027-04-20' }, { issued: d('2027-04-05') })).toBe(
      'posting_outside_window',
    )
    expect(
      noticeProblem(posting, { given_on: '2027-04-15' }, { issued: d('2027-04-05') }),
    ).toBeNull()
    expect(noticeProblem(posting, { given_on: '2027-04-15' }, {})).toBe('posting_outside_window')
  })

  it('checks nothing for a notice with neither param', () =>
    expect(noticeProblem({}, { given_on: '2027-04-15' }, {})).toBeNull())
})
