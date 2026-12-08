import { describe, expect, it } from 'vitest'
import type { LifecycleTransition } from '@/features/packs/schema'
import { issuesOf } from '@/test/packs/xx/vocabulary/helpers'
import { XX_NULL_OUTCOME, XX_NULL_OUTCOME_MANIFEST } from '@/test/packs/xx/vocabulary/nullOutcome'

function withRuleTo(to: LifecycleTransition['to']) {
  return {
    ...XX_NULL_OUTCOME_MANIFEST,
    lifecycles: (XX_NULL_OUTCOME_MANIFEST.lifecycles ?? []).map((l) =>
      l.key === XX_NULL_OUTCOME.key
        ? { ...l, transitions: l.transitions.map((t) => (t.key === 'rule' ? { ...t, to } : t)) }
        : l,
    ),
  }
}

describe('an outcome mapped to no state', () => {
  it('parses a move that records an outcome without changing state', () =>
    expect(issuesOf(XX_NULL_OUTCOME_MANIFEST)).toEqual([]))

  it('still needs every outcome covered', () =>
    expect(issuesOf(withRuleTo({ granted: 'granted' }))).toEqual([
      expect.stringContaining('does not map outcome no_ruling'),
    ]))
})
