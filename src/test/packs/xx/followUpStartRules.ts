import type { PackRule, StatePack } from '@/features/packs/schema'
import { XX_CLOCK_STEP_RULES } from './clockStepRules'
import { xxPackWith } from './variants'

export const XX_FS_PROJECT_KEY = 'xx.fs.project_window'

const PROJECT_RULE: PackRule = {
  kind: 'clock',
  key: XX_FS_PROJECT_KEY,
  version: 1,
  label: 'Challenge the project approval',
  citation: { label: 'Vellmora Permit Act 15', url: 'https://laws.example/vellmora/15' },
  clockType: 'filing_window',
  whose: 'third_party',
  startEvent: 'project_final_approval',
  length: { unit: 'days', value: 45 },
  direction: 'after',
  consequence: { kind: 'none_stated', text: 'A challenge filed after this date is late.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  overridePolicy: { policy: 'fixed' },
}

const RULES = [...XX_CLOCK_STEP_RULES.manifest.rules, PROJECT_RULE]

export const XX_FOLLOW_UP_STARTS: StatePack = xxPackWith({
  manifest: { ...XX_CLOCK_STEP_RULES.manifest, rules: RULES },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
