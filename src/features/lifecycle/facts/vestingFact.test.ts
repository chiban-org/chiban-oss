import { describe, expect, it } from 'vitest'
import type { CivilDate } from '@/types/civilDate'
import type { CaseFactContext } from './caseFacts'
import { vestingHolds } from './vestingFact'

const KIND = 'xx.site_specific'

function context(
  on: string,
  vesting: { fixedOn: string; endedOn: string | null; termEndsOn: string | null }[],
): CaseFactContext {
  return {
    facts: { classification: null, dwellingUnits: null, afterTheFact: false },
    events: [],
    clocks: [],
    switches: {},
    today: '2026-01-01' as CivilDate,
    moveOn: on as CivilDate,
    links: [],
    holds: [],
    vesting: vesting.map((r) => ({ vestingKind: KIND, ...r })),
  }
}

const statusOn = (ctx: CaseFactContext) =>
  (['holds', 'ended', 'none'] as const).find((status) =>
    vestingHolds(ctx, { fact: 'vesting', kind: KIND, status }),
  )

describe('the vesting fact on the move date', () => {
  const fixed = { fixedOn: '2027-03-20', endedOn: null, termEndsOn: '2030-03-20' }

  it('holds inside the term', () => expect(statusOn(context('2027-04-01', [fixed]))).toBe('holds'))

  it('has ended once the term has run', () =>
    expect(statusOn(context('2030-03-21', [fixed]))).toBe('ended'))

  it('has ended from the day an event ended it', () =>
    expect(statusOn(context('2027-06-01', [{ ...fixed, endedOn: '2027-06-01' }]))).toBe('ended'))

  it('is none before the record is fixed and with no record', () => {
    expect(statusOn(context('2027-03-19', [fixed]))).toBe('none')
    expect(statusOn(context('2027-04-01', []))).toBe('none')
  })
})
