import type { ApplicationContext } from '@/features/applications/context'
import { buildGateDefinition } from '@/features/gates/registry'
import { withPackForTest } from '@/features/packs/registry'
import type { GateRule, LocalOptionCondition, LocalOptionValues } from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'
import { type FieldProbe, probe } from './probe'

const NOOP_GATE = () => Promise.resolve({ status: 'pass' as const })
const BASE_CONDITION: LocalOptionCondition = { option: 'xx.code', in: ['xx.code.b'] }
const BASE_RULE: GateRule = {
  kind: 'gate',
  key: 'xx.gate.condition',
  version: 1,
  label: 'Condition probe gate',
  citation: { label: 'Vellmora Permit Act 14', url: null },
  gateKind: 'statutory',
  appliesTo: ['active'],
  overridePolicy: { policy: 'fixed' },
  appliesWhen: BASE_CONDITION,
}
const SNAPSHOTS: (LocalOptionValues | null)[] = [
  null,
  { 'xx.code': 'xx.code.a', 'xx.permits_issued': true },
  { 'xx.code': 'xx.code.b', 'xx.permits_issued': true },
  { 'xx.code': null, 'xx.permits_issued': false },
]

function conditionProbe(
  prepare: (rule: GateRule) => GateRule,
  mutate: (condition: LocalOptionCondition) => LocalOptionCondition,
): FieldProbe {
  const inner = probe<GateRule>({
    base: () => BASE_RULE,
    prepare,
    mutate: (rule) => ({ ...rule, appliesWhen: mutate(rule.appliesWhen ?? BASE_CONDITION) }),
    observe: (rule) => {
      const def = buildGateDefinition(rule, NOOP_GATE)
      return SNAPSHOTS.map((applicability) =>
        def.relevantTo?.({ applicability } as ApplicationContext),
      )
    },
  })
  return { run: () => withPackForTest(XX_PACK, () => inner.run()) }
}

const ON_OFF_RULE = (rule: GateRule): GateRule => ({
  ...rule,
  appliesWhen: { option: 'xx.permits_issued', is: true },
})

export function gateConditionProbes(): Record<string, FieldProbe> {
  return {
    'gate.appliesWhen.option': conditionProbe(
      (rule) => rule,
      (c) => ({ ...c, option: 'xx.permits_issued' }),
    ),
    'gate.appliesWhen.is': conditionProbe(ON_OFF_RULE, () => ({
      option: 'xx.permits_issued',
      is: false,
    })),
    'gate.appliesWhen.in': conditionProbe(
      (rule) => rule,
      () => ({ option: 'xx.code', in: ['xx.code.a'] }),
    ),
  }
}
