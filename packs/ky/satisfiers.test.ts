import { describe, expect, it } from 'vitest'
import { decisionDeadlineKeys } from '@/features/decisions/decisionClocks'
import { withPackForTest } from '@/features/packs/registry'
import { KY_PACK } from './index'

const SATISFIER_FLAGS = ['satisfiedByDecision', 'satisfiedByInspection', 'satisfiedByCompletion']

const EXPECTED_SATISFIERS: Record<string, string[]> = {
  'ky.aa.decision': ['decided', 'issued'],
  'ky.plat.preliminary_decision': ['decided', 'issued'],
  'ky.plat.final_decision': ['decided', 'issued'],
}

describe('Kentucky clock satisfiers', () => {
  it('uses no satisfier flag', () =>
    expect(
      KY_PACK.manifest.rules
        .filter((r) => r.kind === 'clock' && SATISFIER_FLAGS.some((f) => f in r))
        .map((r) => r.key),
    ).toEqual([]))

  it('meets each converted clock by the events the old flag stood for', () =>
    expect(
      Object.fromEntries(
        Object.keys(EXPECTED_SATISFIERS).map((key) => {
          const rule = KY_PACK.manifest.rules.find((r) => r.key === key)
          return [key, rule?.kind === 'clock' ? rule.satisfiedBy : undefined]
        }),
      ),
    ).toEqual(EXPECTED_SATISFIERS))

  it('reads every clock a decision meets as a decision date', () =>
    expect(withPackForTest(KY_PACK, () => decisionDeadlineKeys())).toEqual(
      expect.arrayContaining(Object.keys(EXPECTED_SATISFIERS)),
    ))
})
