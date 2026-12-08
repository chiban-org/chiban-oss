import { describe, expect, it } from 'vitest'
import { buildTownCalendar } from '@/features/clocks/townCalendar'
import type { FactEvent } from '@/features/lifecycle/facts/types'
import { packById } from '@/features/packs/registry'
import type { DerivedEvent } from '@/features/packs/schema/vocabulary/clockEvents'
import { XX_PACK } from '@/test/packs/xx/index'
import {
  withDerived,
  XX_DERIVED_RECEIPT,
  XX_RECEIVED_BY_BOARD,
} from '@/test/packs/xx/vocabulary/clockEventsDerived'
import { issuesOf } from '@/test/packs/xx/vocabulary/helpers'
import type { CivilDate } from '@/types/civilDate'
import { type DerivedInputs, type DerivedMeeting, derivedEventDate } from './derivedEvents'

const d = (s: string) => s as CivilDate
const ev = (key: string, seq: number, on: string): FactEvent => ({
  key,
  seq,
  effectiveOn: d(on),
})
const meeting = (
  date: string,
  kind: DerivedMeeting['kind'],
  status: DerivedMeeting['status'],
): DerivedMeeting => ({ date: d(date), kind, status, boardKind: 'land_board' })
const calendar = buildTownCalendar(XX_PACK, [])
const inputs = (events: FactEvent[], meetings: DerivedMeeting[]): DerivedInputs => ({
  events,
  meetings,
  counting: calendar.policy,
  holidays: calendar.current,
})

const receipt: DerivedEvent = {
  earliestOf: [
    { nextRegularMeeting: { boardKind: 'land_board', after: 'received' } },
    { event: 'received', offset: { unit: 'days', value: 35 } },
  ],
}
const submitted = [ev('received', 1, '2027-01-04')]

describe('a derived event date (Connecticut §8-7d(c))', () => {
  it('takes the next regular meeting when sooner, skipping a cancelled one', () => {
    const meetings = [
      meeting('2027-01-12', 'regular', 'cancelled'),
      meeting('2027-01-26', 'regular', 'scheduled'),
    ]
    expect(derivedEventDate(receipt, inputs(submitted, meetings), d('2027-01-25'))).toBeNull()
    expect(derivedEventDate(receipt, inputs(submitted, meetings), d('2027-01-26'))).toBe(
      '2027-01-26',
    )
  })

  it('falls back to the day limit with no regular meeting before it', () => {
    const meetings = [
      meeting('2027-01-20', 'special', 'scheduled'),
      meeting('2027-02-23', 'regular', 'scheduled'),
    ]
    expect(derivedEventDate(receipt, inputs(submitted, meetings), d('2027-02-08'))).toBe(
      '2027-02-08',
    )
  })

  it('waits for every term under latestOf', () => {
    const both: DerivedEvent = { latestOf: [{ event: 'received' }, { event: 'xx.fee_paid' }] }
    expect(derivedEventDate(both, inputs(submitted, []), d('2027-03-01'))).toBeNull()
    expect(
      derivedEventDate(
        both,
        inputs([...submitted, ev('xx.fee_paid', 2, '2027-01-11')], []),
        d('2027-03-01'),
      ),
    ).toBe('2027-01-11')
  })

  it('counts a business day offset over the skipped days', () => {
    const tenOpenDays: DerivedEvent = {
      earliestOf: [
        { event: 'received', offset: { unit: 'business_days', value: 10 } },
        { event: 'received', offset: { unit: 'days', value: 60 } },
      ],
    }
    expect(derivedEventDate(tenOpenDays, inputs(submitted, []), d('2027-03-01'))).toBe('2027-01-18')
  })
})

describe('derived events in a pack', () => {
  it('keeps NH, Maine and Kentucky valid and accepts the xx receipt', () => {
    for (const id of ['nh', 'me', 'ky']) expect(issuesOf(packById(id).manifest)).toEqual([])
    expect(issuesOf(XX_DERIVED_RECEIPT.manifest)).toEqual([])
  })

  it('refuses a derived event that a transition emits or that depends on itself', () => {
    expect(
      issuesOf(
        withDerived(XX_RECEIVED_BY_BOARD, {
          earliestOf: [{ event: XX_RECEIVED_BY_BOARD }, { event: 'received' }],
        }),
      ),
    ).toContain('Derived event xx.received_by_board depends on itself.')
    expect(issuesOf(withDerived('xx.granted_by_silence', receipt))).toContain(
      'Derived event xx.granted_by_silence is also emitted by a transition.',
    )
  })

  it('refuses a derived event that a move emits on its children or on a cover', () => {
    const emittingOnTakeUp = (extra: Record<string, unknown>) => {
      const manifest = XX_DERIVED_RECEIPT.manifest
      return {
        ...manifest,
        lifecycles: (manifest.lifecycles ?? []).map((l) => ({
          ...l,
          transitions: l.transitions.map((t) => (t.key === 'take_up' ? { ...t, ...extra } : t)),
        })),
      }
    }
    const onChildren = emittingOnTakeUp({
      effects: [{ type: 'emit_on_children', event: XX_RECEIVED_BY_BOARD }],
    })
    const onCover = emittingOnTakeUp({
      itemised: [{ field: 'items', label: 'Items', coversEmits: XX_RECEIVED_BY_BOARD }],
      effects: [{ type: 'emit_if_covered' }],
    })
    const emitted = 'Derived event xx.received_by_board is also emitted by a transition.'
    expect(issuesOf(onChildren)).toContain(emitted)
    expect(issuesOf(onCover)).toContain(emitted)
  })

  it('accepts a reserved term event and refuses an unknown one without the pack prefix', () => {
    const terms = (event: string): DerivedEvent => ({
      latestOf: [{ event: 'received' }, { event, offset: { unit: 'days', value: 10 } }],
    })
    expect(issuesOf(withDerived(XX_RECEIVED_BY_BOARD, terms('decided')))).toEqual([])
    expect(issuesOf(withDerived(XX_RECEIVED_BY_BOARD, terms('recieved')))).toContain(
      'Derived event xx.received_by_board waits for event recieved, which the pack does not declare.',
    )
  })

  it('refuses an undeclared term event and an undeclared board type', () => {
    expect(
      issuesOf(
        withDerived(XX_RECEIVED_BY_BOARD, {
          earliestOf: [
            { nextRegularMeeting: { boardKind: 'xx.no_such_board', after: 'received' } },
            { event: 'xx.never_declared' },
          ],
        }),
      ),
    ).toEqual(
      expect.arrayContaining([
        'Derived event xx.received_by_board waits for event xx.never_declared, which the pack does not declare.',
        'Derived event xx.received_by_board waits for a meeting of xx.no_such_board, which is not a declared board type.',
      ]),
    )
  })
})
