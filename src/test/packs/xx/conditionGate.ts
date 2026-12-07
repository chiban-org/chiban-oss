import type { LinkKind, PackRule, StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { xxPackWith } from './variants'

export const XX_RELIES_ON = 'xx.relies_on'
export const XX_RELIANCE_READY = 'xx.reliance_ready'

export const XX_RELIANCE_GATE_RULE: PackRule = {
  kind: 'gate',
  key: XX_RELIANCE_READY,
  version: 1,
  label: 'Relied-on case is ready',
  citation: { label: 'Vellmora Permit Act 15', url: 'https://laws.example/vellmora/permit-act' },
  gateKind: 'statutory',
  appliesTo: ['decided'],
  overridePolicy: { policy: 'fixed' },
  condition: {
    fact: 'linked',
    link: XX_RELIES_ON,
    quantifier: 'none',
    match: { direction: 'outgoing', inCategory: ['open'] },
  },
}

const LINK_KINDS: LinkKind[] = [
  {
    key: XX_RELIES_ON,
    label: 'Relies on',
    shape: 'prerequisite',
    from: 'application',
    to: 'application',
    unmetText: 'Relies on {number}, which is not ready.',
  },
  {
    key: 'court_petition',
    label: 'Court petition',
    from: 'appeal',
    to: 'application',
    targetsMove: true,
    unmetText: "A court petition is pending. Record the court's ruling first.",
  },
]

const RULES = [...XX_PACK.manifest.rules, XX_RELIANCE_GATE_RULE]

export const XX_CONDITION_GATE: StatePack = xxPackWith({
  manifest: {
    rules: RULES,
    linkKinds: LINK_KINDS,
    classifications: XX_PACK.manifest.classifications.map((c) =>
      c.key === 'xx.building_permit'
        ? { ...c, mandatoryRuleKeys: [...c.mandatoryRuleKeys, XX_RELIANCE_READY] }
        : c,
    ),
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
