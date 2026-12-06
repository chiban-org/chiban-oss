import type { PackRule, StatePack } from '@/features/packs/schema'
import { XX_INTAKE_LIFECYCLES } from './intakeLifecycles'
import { XX_SR_CITATION } from './lifecycleRules'
import { xxPackWith } from './variants'

const FILING_LEAD: PackRule = {
  kind: 'clock',
  key: 'xx.lb.filing_lead',
  version: 1,
  label: 'Filing deadline before the acceptance meeting',
  citation: XX_SR_CITATION,
  clockType: 'filing_window',
  whose: 'applicant',
  startEvent: 'acceptance_meeting_set',
  length: { unit: 'days', value: 21 },
  direction: 'before',
  consequence: {
    kind: 'not_accepted_at_meeting',
    text: 'An application filed after this date is not accepted at this meeting.',
  },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  overridePolicy: { policy: 'fixed' },
}

const RULES = [...XX_INTAKE_LIFECYCLES.manifest.rules, FILING_LEAD]

export const XX_BOARD_REFUSAL_AT_VOTE: StatePack = xxPackWith({
  roles: { rules: { filingLead: FILING_LEAD.key } },
  manifest: { ...XX_INTAKE_LIFECYCLES.manifest, rules: RULES },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
