import type { ClockRule, StatePack } from '@/features/packs/schema'
import { XX_APP_LIFECYCLES } from './appLifecycles'
import { XX_SR_CITATION } from './lifecycleRules'
import { XX_HEARING_CLOCK_RULES, xxPackWith } from './variants'

export const XX_BP_VALIDITY_KEY = 'xx.bp.validity'
export const XX_BP_COMPLETENESS_KEY = 'xx.bp.completeness'
export const XX_HEARING_DECISION_KEY = 'xx.pb.decision_after_hearing'

const SHARED = {
  kind: 'clock',
  version: 1,
  citation: XX_SR_CITATION,
  direction: 'after',
  waivable: false,
  overridePolicy: { policy: 'fixed' },
  extension: { allowed: false, note: 'The act provides no extension.' },
} as const

export const XX_BP_VALIDITY: ClockRule = {
  ...SHARED,
  key: XX_BP_VALIDITY_KEY,
  label: 'Permit validity period',
  clockType: 'exercise_by',
  whose: 'applicant',
  startEvent: 'permit_issued',
  length: { unit: 'days', value: 180 },
  consequence: { kind: 'lapse', text: 'The permit lapses unless work starts.' },
  satisfiedBy: ['inspection_passed'],
}

export const XX_BP_COMPLETENESS: ClockRule = {
  ...SHARED,
  key: XX_BP_COMPLETENESS_KEY,
  label: 'Completeness determination deadline',
  clockType: 'action_due',
  whose: 'official',
  startEvent: 'application_received',
  length: { unit: 'days', value: 30 },
  consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
  satisfiedBy: ['application_completed', 'incomplete_notice_sent'],
}

const BASE_RULES = XX_APP_LIFECYCLES.manifest.rules
const RULES = [...BASE_RULES, XX_BP_VALIDITY, XX_BP_COMPLETENESS, ...XX_HEARING_CLOCK_RULES]

export const XX_EVENT_RULES: StatePack = xxPackWith({
  manifest: {
    ...XX_APP_LIFECYCLES.manifest,
    rules: RULES,
    classifications: XX_APP_LIFECYCLES.manifest.classifications.map((c) => {
      if (c.key === 'xx.building_permit') {
        return {
          ...c,
          mandatoryRuleKeys: [...c.mandatoryRuleKeys, XX_BP_VALIDITY_KEY, XX_BP_COMPLETENESS_KEY],
        }
      }
      if (c.key === 'xx.board_variance') {
        return {
          ...c,
          mandatoryRuleKeys: [...c.mandatoryRuleKeys, ...XX_HEARING_CLOCK_RULES.map((r) => r.key)],
        }
      }
      return c
    }),
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
