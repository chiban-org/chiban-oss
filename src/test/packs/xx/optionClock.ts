import type { ClockRule, StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { xxPackWith } from './variants'

export const XX_OPTION_CLOCK_KEY = 'xx.opt.clock'

export const XX_OPTION_CLOCK_RULE: ClockRule = {
  kind: 'clock',
  key: XX_OPTION_CLOCK_KEY,
  version: 1,
  label: 'Code B review',
  citation: { label: 'Vellmora Permit Act 31', url: 'https://laws.example/vellmora/permit-act' },
  clockType: 'action_due',
  whose: 'board',
  startEvent: 'application_accepted',
  length: { unit: 'days', value: 20 },
  direction: 'after',
  consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  onlyWhen: { fact: 'localOption', option: 'xx.code', in: ['xx.code.b'] },
  overridePolicy: { policy: 'fixed' },
}

const RULES = [...XX_PACK.manifest.rules, XX_OPTION_CLOCK_RULE]

export const XX_OPTION_CLOCK: StatePack = xxPackWith({
  manifest: {
    rules: RULES,
    classifications: XX_PACK.manifest.classifications.map((c) =>
      c.key === 'xx.board_variance'
        ? { ...c, mandatoryRuleKeys: [...c.mandatoryRuleKeys, XX_OPTION_CLOCK_KEY] }
        : c,
    ),
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
