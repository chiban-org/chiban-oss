import type { GateRule, OnOffOption, PackRule, StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { XX_LOCAL_OPTIONS } from './localOptions'
import { xxPackWith } from './variants'

export const XX_SITE_REVIEW_OPTION_KEY = 'xx.site_review'
export const XX_SITE_REVIEW_GATE_KEY = 'xx.gate.site_review'

const SITE_REVIEW_OPTION: OnOffOption = {
  kind: 'on_off',
  key: XX_SITE_REVIEW_OPTION_KEY,
  label: 'The town reviews the site before a permit is filed',
  citation: { label: 'Vellmora Permit Act 4', url: 'https://laws.example/vellmora/permit-act' },
  default: false,
  gates: { classifications: [], provisionKinds: [] },
}

export const XX_SITE_REVIEW_GATE: GateRule = {
  kind: 'gate',
  key: XX_SITE_REVIEW_GATE_KEY,
  version: 1,
  label: 'Site review recorded before filing',
  citation: { label: 'Vellmora Permit Act 4', url: 'https://laws.example/vellmora/permit-act' },
  gateKind: 'statutory',
  appliesTo: ['submitted'],
  overridePolicy: { policy: 'fixed' },
  appliesWhen: { option: XX_SITE_REVIEW_OPTION_KEY, is: true },
}

const RULES: PackRule[] = [...XX_PACK.manifest.rules, XX_SITE_REVIEW_GATE]

export const XX_SITE_REVIEW: StatePack = xxPackWith({
  manifest: {
    rules: RULES,
    localOptions: {
      ...XX_LOCAL_OPTIONS,
      options: [...XX_LOCAL_OPTIONS.options, SITE_REVIEW_OPTION],
    },
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
