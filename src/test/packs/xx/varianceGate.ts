import { RECORDED_AT_REGISTRY } from '@/features/decisions/recordingEvent'
import type {
  Lifecycle,
  LinkKind,
  OnlyWhen,
  PackRule,
  ProceedingClassification,
  StatePack,
} from '@/features/packs/schema'
import { XX_BOARD_HEARING_KEY } from './hearingLifecycle'
import { XX_PACK } from './index'
import { XX_RECORDING, XX_VOID_KEY, xxPackWith } from './variants'

export const XX_VARIANCE_GATE_KEY = 'xx.gate.variance_recorded'
export const XX_RELIES_ON_VARIANCE = 'xx.relies_on_variance'
export const XX_VARIANCE_APPROVED = 'xx.variance_approved'
export const XX_UNRECORDED_VARIANCE = 'xx.board_special_exception'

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

const RELIANCE_LINK: LinkKind = {
  key: XX_RELIES_ON_VARIANCE,
  label: 'Relies on a variance',
  shape: 'prerequisite',
  from: 'application',
  to: 'application',
  unmetText: 'Relies on {number}, which is not valid until its certificate is recorded.',
}

const APPROVAL_EMITS = {
  approved: [XX_VARIANCE_APPROVED],
  approved_with_conditions: [XX_VARIANCE_APPROVED],
}

function withApprovalEvent(l: Lifecycle): Lifecycle {
  if (l.key !== XX_BOARD_HEARING_KEY) return l
  return {
    ...l,
    transitions: l.transitions.map((t) =>
      t.key === 'decide' ? { ...t, outcomeEmits: APPROVAL_EMITS } : t,
    ),
  }
}

const BASE = XX_RECORDING.manifest
const LIFECYCLES = (BASE.lifecycles ?? []).map(withApprovalEvent)
const EVENTS = [...(BASE.events ?? []), { key: XX_VARIANCE_APPROVED, label: 'Variance approved' }]
const GATE_PACK_RULES = [...BASE.rules, XX_VARIANCE_GATE_RULE]
const ROLES = {
  gates: { varianceRecorded: XX_VARIANCE_GATE_KEY },
  links: { reliance: XX_RELIES_ON_VARIANCE },
}

export const XX_VARIANCE_GATE: StatePack = xxPackWith({
  roles: ROLES,
  manifest: {
    rules: GATE_PACK_RULES,
    classifications: BASE.classifications,
    linkKinds: [RELIANCE_LINK],
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: GATE_PACK_RULES }] },
})

function unrecordedVariance(): ProceedingClassification {
  const found = XX_PACK.manifest.classifications.find((c) => c.key === 'xx.board_variance')
  if (found === undefined) throw new TypeError('xx.board_variance is missing')
  return { ...found, key: XX_UNRECORDED_VARIANCE, label: 'Special exception' }
}

const CONDITION_RULES: PackRule[] = [
  ...BASE.rules,
  { ...XX_VARIANCE_GATE_RULE, condition: XX_VARIANCE_CONDITION },
]

const BOUND_CLASSIFICATIONS = [...BASE.classifications, unrecordedVariance()].map((c) => ({
  ...c,
  mandatoryRuleKeys: [...c.mandatoryRuleKeys, XX_VARIANCE_GATE_KEY],
}))

export const XX_VARIANCE_CONDITION_GATE: StatePack = xxPackWith({
  roles: ROLES,
  manifest: {
    rules: CONDITION_RULES,
    classifications: BOUND_CLASSIFICATIONS,
    lifecycles: LIFECYCLES,
    events: EVENTS,
    linkKinds: [RELIANCE_LINK],
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: CONDITION_RULES }] },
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
      linkKinds: [...(manifest.linkKinds ?? []), RELIANCE_LINK],
    },
  }
}
