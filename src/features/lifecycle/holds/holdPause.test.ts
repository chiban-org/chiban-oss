import { describe, expect, it } from 'vitest'
import type { CivilDate } from '@/types/civilDate'
import { lastEpisode, resumedDue, unionDays } from './holdPause'

const d = (s: string) => s as CivilDate

describe('unionDays', () => {
  it('counts overlapping spans once', () =>
    expect(
      unionDays([
        { from: d('2027-04-11'), to: d('2027-05-01') },
        { from: d('2027-04-21'), to: d('2027-05-11') },
      ]),
    ).toBe(30))

  it('adds disjoint spans', () =>
    expect(
      unionDays([
        { from: d('2027-04-11'), to: d('2027-04-21') },
        { from: d('2027-05-01'), to: d('2027-05-06') },
      ]),
    ).toBe(15))

  it('counts nothing for no spans', () => expect(unionDays([])).toBe(0))

  it('counts a contained span inside a longer one once', () =>
    expect(
      unionDays([
        { from: d('2027-04-11'), to: d('2027-05-11') },
        { from: d('2027-04-21'), to: d('2027-04-25') },
      ]),
    ).toBe(30))
})

describe('lastEpisode', () => {
  it('keeps only the spans that follow the last resume', () =>
    expect(
      lastEpisode([
        { pausedOn: d('2027-04-01'), resumedOn: d('2027-04-05') },
        { pausedOn: d('2027-04-11'), resumedOn: d('2027-04-21') },
        { pausedOn: d('2027-04-15'), resumedOn: d('2027-04-30') },
      ]),
    ).toEqual([
      { from: '2027-04-11', to: '2027-04-21' },
      { from: '2027-04-15', to: '2027-04-30' },
    ]))

  it('starts a new episode on the day the clock resumed', () =>
    expect(
      lastEpisode([
        { pausedOn: d('2027-04-01'), resumedOn: d('2027-04-05') },
        { pausedOn: d('2027-04-05'), resumedOn: d('2027-04-08') },
      ]),
    ).toEqual([{ from: '2027-04-05', to: '2027-04-08' }]))
})

describe('resumedDue', () => {
  it('extends the due date by the union of the last episode', () =>
    expect(
      resumedDue(d('2027-05-31'), [
        { pausedOn: d('2027-04-11'), resumedOn: d('2027-05-01') },
        { pausedOn: d('2027-04-21'), resumedOn: d('2027-05-11') },
      ]),
    ).toEqual({ days: 30, newDue: '2027-06-30' }))
})
