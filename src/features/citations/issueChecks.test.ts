import { describe, expect, it } from 'vitest'
import {
  maximumFineCents,
  payableFineCents,
  serviceProblem,
} from '@/features/citations/issueChecks'
import { XX_CITATION_RULE } from '@/test/packs/xx/citation'

describe('citation issue checks', () => {
  it('needs the violator absent for service on an adult and attempts for posting', () => {
    expect(
      serviceProblem(XX_CITATION_RULE, { method: 'adult_on_premises', violatorAbsent: true }),
    ).toBeNull()
    expect(
      serviceProblem(XX_CITATION_RULE, {
        method: 'adult_on_premises',
        violatorAbsent: false as true,
      }),
    ).toBe('service_facts_missing')
    expect(serviceProblem(XX_CITATION_RULE, { method: 'posting', attempts: ' ' })).toBe(
      'service_facts_missing',
    )
    expect(serviceProblem(XX_CITATION_RULE, { method: 'posting', attempts: 'Twice.' })).toBeNull()
  })

  it('refuses a method the rule does not offer', () => {
    const rule = { ...XX_CITATION_RULE, serviceMethods: ['personal' as const] }
    expect(serviceProblem(rule, { method: 'first_class_mail' })).toBe('method_not_allowed')
  })

  it('reads the payable fine and the most the board may impose', () => {
    const two = { fineCents: null, uncontestedFineCents: 5000, contestedMaxCents: 25000 }
    const single = { fineCents: 10000, uncontestedFineCents: null, contestedMaxCents: null }
    expect([payableFineCents(two), maximumFineCents(two)]).toEqual([5000, 25000])
    expect([payableFineCents(single), maximumFineCents(single)]).toEqual([10000, 10000])
  })
})
