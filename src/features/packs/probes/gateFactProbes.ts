import { evaluateCondition } from '@/features/lifecycle/facts/evaluate'
import type { FactCondition, GateRule, OnlyWhen } from '@/features/packs/schema'
import { FACT_PROBE_CASES, PROBE_CONTEXT } from './factProbes'
import { type FieldProbe, probe } from './probe'

const CONTEXT = {
  ...PROBE_CONTEXT,
  facts: {
    ...PROBE_CONTEXT.facts,
    determinations: { 'xx.wetland_buffer': true },
    localOptions: { 'xx.probe_option': 'kept' },
  },
}

const GATE: GateRule = {
  kind: 'gate',
  key: 'xx.probe_gate',
  version: 1,
  label: 'Probe gate',
  citation: { label: 'Vellmora Permit Act 15', url: 'https://laws.example/vellmora/permit-act' },
  gateKind: 'statutory',
  appliesTo: ['decided'],
  overridePolicy: { policy: 'fixed' },
}

function gateProbe(base: OnlyWhen, changed: OnlyWhen): FieldProbe {
  return probe<GateRule>({
    base: () => ({ ...GATE, condition: base }),
    mutate: (g) => ({ ...g, condition: changed }),
    observe: (g) => g.condition !== undefined && evaluateCondition(CONTEXT, g.condition),
  })
}

const RESIDENTIAL: FactCondition = { fact: 'classification', in: ['residential'] }
const WETLAND: FactCondition = { fact: 'determination', key: 'xx.wetland_buffer', is: true }
const OPTION: FactCondition = { fact: 'localOption', option: 'xx.probe_option', is: 'kept' }

const LEGACY: Record<string, FieldProbe> = {
  'gate.condition': gateProbe(RESIDENTIAL, [
    RESIDENTIAL,
    { fact: 'classification', in: ['nonresidential'] },
  ]),
  'gate.condition.fact': gateProbe(RESIDENTIAL, { fact: 'dwellingUnits', gt: 5 }),
  'gate.condition.in': gateProbe(RESIDENTIAL, { fact: 'classification', in: ['nonresidential'] }),
  'gate.condition.gt': gateProbe(
    { fact: 'dwellingUnits', gt: 1 },
    { fact: 'dwellingUnits', gt: 5 },
  ),
  'gate.condition.key': gateProbe(WETLAND, { ...WETLAND, key: 'xx.other' }),
  'gate.condition.is': gateProbe(WETLAND, { ...WETLAND, is: false }),
  'gate.condition.option': gateProbe(OPTION, { ...OPTION, option: 'xx.other_option' }),
}

export function gateFactProbes(): Record<string, FieldProbe> {
  const runner = Object.fromEntries(
    FACT_PROBE_CASES.map((c) => [`gate.condition.${c.path}`, gateProbe(c.base, c.change(c.base))]),
  )
  return { ...LEGACY, ...runner }
}
