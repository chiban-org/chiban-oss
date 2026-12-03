import { describe, expect, it } from 'vitest'
import { KY_PACK } from './index'

describe('Kentucky rules bound to a plat classification', () => {
  it('none is labelled as a map amendment rule', () => {
    const labelOf = new Map(
      KY_PACK.ruleAreas.flatMap((area) => area.rules).map((rule) => [rule.key, rule.label]),
    )
    const platRuleKeys = KY_PACK.manifest.classifications
      .filter((c) => c.key.startsWith('ky.plat_'))
      .flatMap((c) => c.mandatoryRuleKeys)
    expect(platRuleKeys.length).toBeGreaterThan(0)
    const labels = platRuleKeys.map((key) => labelOf.get(key) ?? '')
    expect(labels.filter((label) => /map amendment/i.test(label))).toEqual([])
  })
})
