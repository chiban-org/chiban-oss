import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import { XX_CT_DECISION_KEY, XX_LINKED_FLOOR } from '@/test/packs/xx/vocabulary/clockEventsBounds'
import { issuesOf, withRuleField } from '@/test/packs/xx/vocabulary/helpers'
import { addDays, type CivilDate } from '@/types/civilDate'
import { boundedDue, linkedBoundDate } from './linkedBounds'

const d = (s: string) => s as CivilDate

describe('a due date bounded by a linked case (Vellmora Permit Act 21)', () => {
  it('raises the due date to the floor', () =>
    expect(boundedDue(d('2027-08-05'), d('2027-08-12'), null)).toEqual({
      due: '2027-08-12',
      kind: 'statutory_floor',
    }))
  it('leaves a due date already past the floor', () =>
    expect(boundedDue(d('2027-08-19'), d('2027-08-12'), null)).toEqual({
      due: '2027-08-19',
      kind: null,
    }))
  it('lowers the due date to a ceiling', () =>
    expect(boundedDue(d('2027-08-19'), null, d('2027-08-12'))).toEqual({
      due: '2027-08-12',
      kind: 'statutory_exception',
    }))

  it('takes the latest floor and the earliest ceiling over the linked cases', () => {
    const linked = [
      {
        link: 'xx.l',
        events: [
          { key: 'decided', seq: 3, effectiveOn: d('2027-07-08') },
          { key: 'decided', seq: 9, effectiveOn: d('2027-07-20') },
        ],
        clocks: [],
      },
      {
        link: 'xx.l',
        events: [{ key: 'decided', seq: 4, effectiveOn: d('2027-07-12') }],
        clocks: [{ ruleKey: 'xx.c', currentDue: d('2027-09-01') }],
      },
      {
        link: 'xx.other',
        events: [{ key: 'decided', seq: 5, effectiveOn: d('2027-12-01') }],
        clocks: [],
      },
    ]
    const count = (start: CivilDate, days: number) => addDays(start, days)
    const byEvent = { link: 'xx.l', event: 'decided', plusDays: 35 }
    expect(linkedBoundDate(byEvent, linked, count, 'latest')).toBe('2027-08-24')
    expect(linkedBoundDate(byEvent, linked, count, 'earliest')).toBe('2027-08-16')
    expect(
      linkedBoundDate({ link: 'xx.l', clock: 'xx.c', plusDays: 0 }, linked, count, 'latest'),
    ).toBe('2027-09-01')
    expect(
      linkedBoundDate({ link: 'xx.l', clock: 'xx.none', plusDays: 0 }, linked, count, 'latest'),
    ).toBeNull()
  })
})

describe('bounds in a pack', () => {
  it('keeps NH, Maine and Kentucky valid and accepts the xx floor', () => {
    for (const id of ['nh', 'me', 'ky']) expect(issuesOf(packById(id).manifest)).toEqual([])
    expect(issuesOf(XX_LINKED_FLOOR.manifest)).toEqual([])
  })

  it('refuses an undeclared link kind, an unknown clock and a refused adjustment', () => {
    const bad = withRuleField(XX_LINKED_FLOOR.manifest, XX_CT_DECISION_KEY, {
      allowedAdjustments: ['tolling'],
      bounds: {
        floor: { link: 'xx.no_such_link', event: 'final_action_taken', plusDays: 35 },
        ceiling: { link: 'xx.wetlands_for', clock: 'xx.no_such_clock', plusDays: 0 },
      },
    })
    expect(issuesOf(bad)).toEqual(
      expect.arrayContaining([
        'clock xx.ct.decision is bounded through link xx.no_such_link, which the pack does not declare',
        'clock xx.ct.decision is bounded by clock xx.no_such_clock, which the pack does not declare',
        'clock xx.ct.decision has a floor but does not allow statutory_floor adjustments',
        'clock xx.ct.decision has a ceiling but does not allow statutory_exception adjustments',
      ]),
    )
  })

  it('refuses a bound event the pack does not know, with or without its prefix', () => {
    const typo = withRuleField(XX_LINKED_FLOOR.manifest, XX_CT_DECISION_KEY, {
      bounds: { floor: { link: 'xx.wetlands_for', event: 'final_action_takn', plusDays: 35 } },
    })
    expect(issuesOf(typo)).toContain(
      'clock xx.ct.decision is bounded by event final_action_takn, which the pack does not declare',
    )
  })

  it('refuses a bound naming both an event and a clock', () => {
    const both = withRuleField(XX_LINKED_FLOOR.manifest, XX_CT_DECISION_KEY, {
      bounds: {
        floor: {
          link: 'xx.wetlands_for',
          event: 'final_action_taken',
          clock: 'xx.ct.decision',
          plusDays: 1,
        },
      },
    })
    expect(issuesOf(both)).toContain(
      'clock xx.ct.decision floor names exactly one of event and clock',
    )
  })
})
