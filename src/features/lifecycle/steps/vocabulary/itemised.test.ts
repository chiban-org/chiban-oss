import { describe, expect, it } from 'vitest'
import { coversEvery, itemisedProblem, itemKeysOf } from './itemised'
import { itemLines } from './itemLines'

const reasons = { field: 'reasons', label: 'Reasons', requireCitation: true } as const
const addressed = {
  field: 'addressed',
  label: 'Items addressed',
  from: { transition: 'disapprove', field: 'reasons', mode: 'subset' },
  coversEmits: 'xx.response_complete',
} as const
const accepted = {
  field: 'accepted_option',
  label: 'Option accepted',
  from: { transition: 'offer', field: 'options', mode: 'choice' },
} as const
const earlier = [{ key: 'drainage' }, { key: 'access' }]

describe('itemised payloads (Vellmora Permit Act 50)', () => {
  it('needs a citation on every reason', () =>
    expect(itemisedProblem(reasons, 'drainage | Runoff', null)).toBe('citation_required:drainage'))

  it('limits a response to the earlier items', () => {
    expect(itemisedProblem(addressed, 'drainage | Basin added', earlier)).toBeNull()
    expect(itemisedProblem(addressed, 'parking | Added', earlier)).toBe('not_in_earlier:parking')
    expect(itemisedProblem(addressed, 'drainage | x', null)).toBe('no_earlier_move')
  })

  it('refuses a repeated key and a malformed line', () => {
    expect(itemisedProblem(addressed, 'drainage | a\ndrainage | b', earlier)).toBe(
      'duplicate_item:drainage',
    )
    expect(itemisedProblem(addressed, 'drainage', earlier)).toBe('item_line_malformed')
  })

  it('takes one key from the earlier move as a choice', () => {
    expect(itemisedProblem(accepted, 'access', earlier)).toBeNull()
    expect(itemisedProblem(accepted, 'land_swap', earlier)).toBe('not_in_earlier:land_swap')
    expect(itemisedProblem(accepted, 'access', null)).toBe('no_earlier_move')
  })

  it('checks nothing when the field is left out', () =>
    expect(itemisedProblem(addressed, undefined, earlier)).toBeNull())

  it('reads items one per line, skipping blank lines', () => {
    expect(itemLines('drainage | Runoff | VPA 50(2)\n\n access | Gate ')).toEqual({
      ok: true,
      value: [
        { key: 'drainage', text: 'Runoff', citation: 'VPA 50(2)' },
        { key: 'access', text: 'Gate' },
      ],
    })
    expect(itemLines('drainage | Runoff | VPA | more')).toEqual({
      ok: false,
      error: 'item_line_malformed',
    })
    expect(itemLines(' | Runoff')).toEqual({ ok: false, error: 'item_line_malformed' })
  })

  it('reads the keys of an itemised list or a multiselect', () => {
    expect(itemKeysOf('drainage | a\naccess | b')).toEqual(['drainage', 'access'])
    expect(itemKeysOf(['variance', 'density_bonus'])).toEqual(['variance', 'density_bonus'])
    expect(itemKeysOf(undefined)).toEqual([])
  })

  it('knows when a response covers every earlier item', () => {
    expect(coversEvery('drainage | a\naccess | b', earlier)).toBe(true)
    expect(coversEvery('drainage | a', earlier)).toBe(false)
  })
})
