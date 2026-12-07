import type { BoardType, ClockRule, StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { XX_MA_COURT_LINK } from './mapAmendmentKeys'
import { XX_MA_PACK_EVENTS, XX_MAP_AMENDMENT_LIFECYCLE } from './mapAmendmentLifecycle'
import { XX_MA_OPTIONS } from './mapAmendmentOptions'
import { XX_MA_CLASSIFICATION, XX_MA_RULES } from './mapAmendmentRules'
import { type RouteOnNode, withRouteCases } from './routeCases'
import { XX_OPTIONAL_HEARING, xxPackWith } from './variants'

export const XX_COUNCIL_TYPE: BoardType = {
  key: 'council',
  function: 'legislative',
  article: 'a',
  label: 'Vellmora Council',
  defaultShortName: 'Council',
  shortLabel: 'Council',
  abbreviation: 'Council',
  description: 'Fictional.',
}

export const XX_FINAL_PROBE_RULE: ClockRule = {
  kind: 'clock',
  key: 'xx.final.probe',
  version: 1,
  label: 'Follow-up after an approving final action',
  citation: { label: 'Vellmora Permit Act 43', url: 'https://laws.example/vellmora/permit-act' },
  clockType: 'action_due',
  whose: 'official',
  startEvent: 'final_action_taken',
  length: { unit: 'days', value: 30 },
  direction: 'after',
  consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  onlyWhen: { fact: 'outcome', in: ['approved', 'approved_with_conditions'] },
  overridePolicy: { policy: 'fixed' },
}

export function withFinalProbe(pack: StatePack): StatePack {
  const rules = [...pack.manifest.rules, XX_FINAL_PROBE_RULE]
  return {
    ...pack,
    manifest: {
      ...pack.manifest,
      rules,
      classifications: pack.manifest.classifications.map((c) => ({
        ...c,
        mandatoryRuleKeys: [...c.mandatoryRuleKeys, XX_FINAL_PROBE_RULE.key],
      })),
    },
    ruleAreas: [{ title: 'All rules', rules }],
  }
}

const RULES = [...XX_PACK.manifest.rules, ...XX_MA_RULES]

const COURT_CITATION = {
  label: 'Vellmora Permit Act 42',
  url: 'https://laws.example/vellmora/permit-act',
}

const XX_MA_ROUTES: RouteOnNode[] = [
  {
    key: 'xx.mapAmendment.1',
    label: COURT_CITATION.label,
    from: { node: 'legislative_decision' },
    node: 'court_petition',
    windowRuleKey: 'xx.appeal.map_court',
    citation: COURT_CITATION,
  },
  {
    key: 'xx.mapAmendment.2',
    label: COURT_CITATION.label,
    from: { node: 'planning_decision' },
    node: 'court_petition',
    windowRuleKey: 'xx.appeal.map_court',
    citation: COURT_CITATION,
  },
]

const XX_MAP_AMENDMENT_BASE: StatePack = withRouteCases(
  xxPackWith({
    manifest: {
      rules: RULES,
      localOptions: {
        ...XX_PACK.manifest.localOptions,
        options: [...XX_PACK.manifest.localOptions.options, ...XX_MA_OPTIONS],
      },
      boardTypes: [...XX_PACK.manifest.boardTypes, XX_COUNCIL_TYPE],
      classifications: [...XX_OPTIONAL_HEARING.manifest.classifications, XX_MA_CLASSIFICATION],
      lifecycles: [...(XX_PACK.manifest.lifecycles ?? []), XX_MAP_AMENDMENT_LIFECYCLE],
      lifecycleRoles: [{ key: 'aggrieved_person', label: 'Aggrieved person' }],
      events: XX_MA_PACK_EVENTS,
      linkKinds: [
        {
          key: XX_MA_COURT_LINK,
          label: 'Court petition',
          from: 'appeal',
          to: 'application',
          targetsMove: true,
          unmetText: "A court petition is pending. Record the court's ruling first.",
        },
      ],
    },
    pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
  }),
  XX_MA_ROUTES,
  XX_MA_COURT_LINK,
)

export const XX_MAP_AMENDMENT: StatePack = withFinalProbe(XX_MAP_AMENDMENT_BASE)
