import type { ClockRule, StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { withVarianceReliance } from './varianceGate'
import { xxPackWith } from './variants'

export const XX_FIXED_CLOCK_KEY = 'xx.fixed.clock'

export const XX_FIXED_CLOCK_RULE: ClockRule = {
  kind: 'clock',
  key: XX_FIXED_CLOCK_KEY,
  version: 1,
  label: 'Approval must be exercised',
  citation: { label: 'Vellmora Permit Act 33', url: 'https://laws.example/vellmora/permit-act' },
  clockType: 'exercise_by',
  whose: 'applicant',
  startEvent: 'final_approval',
  length: { unit: 'months', value: 24 },
  direction: 'after',
  consequence: { kind: 'lapse', text: 'The approval lapses unless it is exercised.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  relianceFloorMonths: 6,
  allowedAdjustments: [],
  overridePolicy: { policy: 'fixed' },
}

const RULES = [...XX_PACK.manifest.rules, XX_FIXED_CLOCK_RULE]

export const XX_FIXED_CLOCK: StatePack = withVarianceReliance(
  xxPackWith({
    roles: { rules: { appealsExercise: XX_FIXED_CLOCK_KEY } },
    manifest: {
      rules: RULES,
      classifications: XX_PACK.manifest.classifications.map((c) =>
        c.key === 'xx.board_variance'
          ? { ...c, mandatoryRuleKeys: [...c.mandatoryRuleKeys, XX_FIXED_CLOCK_KEY] }
          : c,
      ),
    },
    pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
  }),
)
