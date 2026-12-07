import { describe, expect, it } from 'vitest'
import '@/features/gates/coreGates'
import '@/features/gates/registerAll'
import { gateByKey, registeredGates } from '@/features/gates/registry'
import { withPackForTest } from '@/features/packs/registry'
import type { PackRule, StatePack } from '@/features/packs/schema'
import {
  XX_CONDITION_GATE,
  XX_RELIANCE_GATE_RULE,
  XX_RELIANCE_READY,
} from '@/test/packs/xx/conditionGate'

const REVISED_LABEL = 'Relied-on case is ready (revised)'

const REVISED: PackRule = { ...XX_RELIANCE_GATE_RULE, version: 2, label: REVISED_LABEL }

const RULES = [...XX_CONDITION_GATE.manifest.rules, REVISED]

const REVISED_PACK: StatePack = {
  ...XX_CONDITION_GATE,
  manifest: { ...XX_CONDITION_GATE.manifest, rules: RULES },
  ruleAreas: [{ title: 'All rules', rules: RULES }],
}

describe('a revised condition gate', () => {
  it('registers only the latest version of the gate', () =>
    withPackForTest(REVISED_PACK, () =>
      expect(
        registeredGates()
          .filter((g) => g.key === XX_RELIANCE_READY)
          .map((g) => g.label),
      ).toEqual([REVISED_LABEL]),
    ))

  it('finds the latest version by key', () =>
    withPackForTest(REVISED_PACK, () =>
      expect(gateByKey(XX_RELIANCE_READY)?.label).toBe(REVISED_LABEL),
    ))
})
