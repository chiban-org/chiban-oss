import type { ClockRule, PackRule, StatePack } from '@/features/packs/schema'
import { XX_APP_LIFECYCLES } from './appLifecycles'
import { XX_SR_CITATION } from './lifecycleRules'
import { xxPackWith } from './variants'

export const XX_BP_REVIEW_DAYS_KEY = 'xx.bp.review_days'
export const XX_BP_REVIEW_KEY = 'xx.bp.review'
export const XX_BP_REVIEW_AFTER_COMPLETION_KEY = 'xx.bp.review_after_completion'
export const XX_SCOPED_TYPE_KEYS = ['XB', 'XT', 'XO'] as const

const REVIEW_DAYS: PackRule = {
  kind: 'town_setting',
  key: XX_BP_REVIEW_DAYS_KEY,
  version: 1,
  label: 'Days to review a building permit',
  citation: XX_SR_CITATION,
  unit: 'days',
  overridePolicy: { policy: 'delegated_choice', range: { min: 5, max: 90 }, default: 30 },
}

function reviewClock(
  key: string,
  label: string,
  startEvent: 'application_received' | 'application_completed',
): ClockRule {
  return {
    kind: 'clock',
    key,
    version: 1,
    label,
    citation: XX_SR_CITATION,
    clockType: 'action_due',
    whose: 'official',
    startEvent,
    length: { unit: 'days', fromSetting: XX_BP_REVIEW_DAYS_KEY, scope: 'application_type' },
    direction: 'after',
    consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
    extension: { allowed: false, note: 'The act provides no extension.' },
    waivable: false,
    overridePolicy: REVIEW_DAYS.overridePolicy,
  }
}

const RULES: PackRule[] = [
  ...XX_APP_LIFECYCLES.manifest.rules,
  REVIEW_DAYS,
  reviewClock(XX_BP_REVIEW_KEY, 'Review the application', 'application_received'),
  reviewClock(
    XX_BP_REVIEW_AFTER_COMPLETION_KEY,
    'Review the completed application',
    'application_completed',
  ),
]

export const XX_SCOPED_SETTING_RULES: StatePack = xxPackWith({
  manifest: { ...XX_APP_LIFECYCLES.manifest, rules: RULES },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
