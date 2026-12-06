import { describe, expect, it } from 'vitest'
import type { ApplicationContext } from '@/features/applications/context'
import '@/features/gates/coreGates'
import '@/features/gates/registerAll'
import { buildGateDefinition, registeredGates } from '@/features/gates/registry'
import { withPackForTest } from '@/features/packs/registry'
import type { GateRule } from '@/features/packs/schema'
import { STATE_CATEGORIES } from '@/features/packs/schema/stateCategories'
import { XX_PACK } from '@/test/packs/xx'

const gate: GateRule = {
  kind: 'gate',
  key: 'xx.g',
  version: 1,
  label: 'Gate',
  citation: { label: 'Vellmora Permit Act 14', url: null },
  gateKind: 'statutory',
  appliesTo: ['active'],
  overridePolicy: { policy: 'fixed' },
}
const NOOP = () => Promise.resolve({ status: 'pass' as const })

describe('gate definitions', () => {
  it("derives relevance from a gate rule's local option condition", () => {
    const def = withPackForTest(XX_PACK, () =>
      buildGateDefinition({ ...gate, appliesWhen: { option: 'xx.code', in: ['xx.code.b'] } }, NOOP),
    )
    withPackForTest(XX_PACK, () => {
      expect(
        def.relevantTo?.({
          applicability: { 'xx.code': 'xx.code.b' },
        } as unknown as ApplicationContext),
      ).toBe(true)
      expect(
        def.relevantTo?.({
          applicability: { 'xx.code': 'xx.code.a' },
        } as unknown as ApplicationContext),
      ).toBe(false)
      expect(def.relevantTo?.({ applicability: null } as unknown as ApplicationContext)).toBe(false)
    })
    expect(buildGateDefinition(gate, NOOP).relevantTo).toBeUndefined()
  })

  it('applies every registered gate to state categories only', () => {
    for (const definition of registeredGates()) {
      expect(definition.appliesTo.every((c) => STATE_CATEGORIES.includes(c))).toBe(true)
    }
  })
})
