import { describe, expect, it } from 'vitest'
import { XX_PERMIT_LIFECYCLE } from '@/test/packs/xx/permitLifecycle'
import { err } from '@/types/result'
import { resolvePurpose } from './resolvePurpose'

const ON = { switches: { 'xx.direct_issue': true }, optionalStatesOff: [] }
const OFF = { switches: { 'xx.direct_issue': false }, optionalStatesOff: [] }

function keyOf(result: ReturnType<typeof resolvePurpose>): string | undefined {
  return result.ok ? result.value.key : undefined
}

describe('resolvePurpose on the xx permit lifecycle', () => {
  it('finds the issue move from decided', () =>
    expect(keyOf(resolvePurpose(XX_PERMIT_LIFECYCLE, 'decided', 'issue', OFF))).toBe('issue'))

  it('finds the counter issue only with the switch on', () => {
    expect(keyOf(resolvePurpose(XX_PERMIT_LIFECYCLE, 'submitted', 'issue', ON))).toBe(
      'issue_at_counter',
    )
    expect(resolvePurpose(XX_PERMIT_LIFECYCLE, 'submitted', 'issue', OFF)).toEqual(
      err('no_transition'),
    )
  })

  it('picks the decide move by outcome', () =>
    expect(
      keyOf(
        resolvePurpose(XX_PERMIT_LIFECYCLE, 'under_review', 'decide', {
          ...OFF,
          outcome: 'denied',
        }),
      ),
    ).toBe('decide'))

  it('refuses an outcome the move does not map', () =>
    expect(
      resolvePurpose(XX_PERMIT_LIFECYCLE, 'under_review', 'decide', { ...OFF, outcome: 'tabled' }),
    ).toEqual(err('no_transition')))

  it('needs the actor to tell the two withdrawals apart', () => {
    expect(resolvePurpose(XX_PERMIT_LIFECYCLE, 'submitted', 'withdraw', OFF)).toEqual(
      err('ambiguous_transition'),
    )
    expect(
      keyOf(
        resolvePurpose(XX_PERMIT_LIFECYCLE, 'submitted', 'withdraw', {
          ...OFF,
          actor: 'applicant',
        }),
      ),
    ).toBe('withdraw_by_applicant')
    expect(
      keyOf(
        resolvePurpose(XX_PERMIT_LIFECYCLE, 'submitted', 'withdraw', { ...OFF, actor: 'official' }),
      ),
    ).toBe('withdraw')
  })

  it('skips a move whose target is a switched-off optional state', () => {
    const lifecycle = {
      ...XX_PERMIT_LIFECYCLE,
      states: XX_PERMIT_LIFECYCLE.states.map((s) =>
        s.key === 'decided' ? { ...s, optional: { bypass: 'issue' } } : s,
      ),
    }
    expect(
      resolvePurpose(lifecycle, 'under_review', 'decide', {
        ...OFF,
        outcome: 'approved',
        optionalStatesOff: ['decided'],
      }),
    ).toEqual(err('no_transition'))
  })
})
