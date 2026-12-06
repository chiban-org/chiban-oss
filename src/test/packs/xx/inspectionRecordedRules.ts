import type { ClockRule, StatePack } from '@/features/packs/schema'
import { XX_BP_VALIDITY, XX_EVENT_RULES } from './eventRules'
import { xxPackWith } from './variants'

export const XX_BP_COMMENCEMENT_KEY = 'xx.bp.commencement'

const XX_BP_COMMENCEMENT: ClockRule = {
  ...XX_BP_VALIDITY,
  key: XX_BP_COMMENCEMENT_KEY,
  label: 'Work commenced',
  consequence: { kind: 'lapse', text: 'The permit lapses unless work has commenced.' },
  satisfiedBy: ['inspection_recorded'],
}

const RULES = [...XX_EVENT_RULES.manifest.rules, XX_BP_COMMENCEMENT]

export const XX_INSPECTION_RECORDED_RULES: StatePack = xxPackWith({
  manifest: {
    ...XX_EVENT_RULES.manifest,
    rules: RULES,
    classifications: XX_EVENT_RULES.manifest.classifications.map((c) =>
      c.key === 'xx.building_permit'
        ? { ...c, mandatoryRuleKeys: [...c.mandatoryRuleKeys, XX_BP_COMMENCEMENT_KEY] }
        : c,
    ),
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
