import { RECORDED_AT_REGISTRY } from '@/features/decisions/recordingEvent'
import type { LinkKind, OnlyWhen, PackRule, StatePack } from '@/features/packs/schema'
import { XX_RECORDING, XX_VOID_KEY, xxPackWith } from './variants'

export const XX_VARIANCE_GATE_KEY = 'xx.gate.variance_recorded'
export const XX_RELIES_ON_VARIANCE = 'xx.relies_on_variance'
export const XX_VARIANCE_APPROVED = 'xx.variance_approved'

export const XX_VARIANCE_GATE_RULE: PackRule = {
  kind: 'gate',
  key: XX_VARIANCE_GATE_KEY,
  version: 1,
  label: 'Variance relied on is recorded',
  citation: { label: 'Vellmora Permit Act 14', url: 'https://laws.example/vellmora/permit-act' },
  gateKind: 'statutory',
  appliesTo: ['active', 'decided'],
  overridePolicy: { policy: 'fixed' },
}

export const XX_VARIANCE_CONDITION: OnlyWhen = {
  fact: 'linked',
  link: XX_RELIES_ON_VARIANCE,
  quantifier: 'none',
  match: {
    direction: 'outgoing',
    qualifies: [
      { fact: 'bound', rule: XX_VOID_KEY },
      { fact: 'event', event: XX_VARIANCE_APPROVED, occurred: true },
      { fact: 'event', event: RECORDED_AT_REGISTRY, occurred: false },
    ],
  },
}

export const XX_RELIANCE_LINK: LinkKind = {
  key: XX_RELIES_ON_VARIANCE,
  label: 'Relies on a variance',
  shape: 'prerequisite',
  from: 'application',
  to: 'application',
  unmetText: 'Relies on {number}, which is not valid until its certificate is recorded.',
}

export const XX_VARIANCE_BASE = XX_RECORDING.manifest
const GATE_PACK_RULES = [...XX_VARIANCE_BASE.rules, XX_VARIANCE_GATE_RULE]
export const XX_VARIANCE_ROLES = {
  gates: { varianceRecorded: XX_VARIANCE_GATE_KEY },
  links: { reliance: XX_RELIES_ON_VARIANCE },
}

export const XX_VARIANCE_GATE: StatePack = xxPackWith({
  roles: XX_VARIANCE_ROLES,
  manifest: {
    rules: GATE_PACK_RULES,
    classifications: XX_VARIANCE_BASE.classifications,
    linkKinds: [XX_RELIANCE_LINK],
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: GATE_PACK_RULES }] },
})

export function withVarianceReliance(pack: StatePack): StatePack {
  const { manifest } = pack
  return {
    ...pack,
    manifest: {
      ...manifest,
      roles: {
        ...manifest.roles,
        links: { ...manifest.roles.links, reliance: XX_RELIES_ON_VARIANCE },
      },
      linkKinds: [...(manifest.linkKinds ?? []), XX_RELIANCE_LINK],
    },
  }
}
