import type { PackRule, StatePack } from '@/features/packs/schema'
import { XX_INTAKE_LIFECYCLES, XX_SITE_PLAN_KEY } from './intakeLifecycles'
import { courtWindow } from './projectFinality'
import { XX_SIGNIFICANT_HELP, XX_SIGNIFICANT_QUESTION } from './significance'
import { xxPackWith } from './variants'

export const XX_SP_ORDINARY_COURT = courtWindow('xx.appeal.sp_court', 'Court appeal', 30, {
  startEvent: 'board_vote',
  onlyWhen: { fact: 'significantDecision', is: false },
})
export const XX_SP_SIGNIFICANT_COURT = courtWindow(
  'xx.appeal.sp_significant_court',
  'Court appeal of a significant decision',
  10,
  { startEvent: 'board_vote', onlyWhen: { fact: 'significantDecision', is: true } },
)

const WINDOWS = [XX_SP_ORDINARY_COURT, XX_SP_SIGNIFICANT_COURT]
const RULES: PackRule[] = [...XX_INTAKE_LIFECYCLES.manifest.rules, ...WINDOWS]

export const XX_PINNED_SIGNIFICANCE: StatePack = xxPackWith({
  manifest: {
    ...XX_INTAKE_LIFECYCLES.manifest,
    rules: RULES,
    classifications: XX_INTAKE_LIFECYCLES.manifest.classifications.map((c) =>
      c.key === XX_SITE_PLAN_KEY
        ? {
            ...c,
            significanceApplies: true,
            mandatoryRuleKeys: [...c.mandatoryRuleKeys, ...WINDOWS.map((w) => w.key)],
          }
        : c,
    ),
  },
  pack: {
    ruleAreas: [{ title: 'All rules', rules: RULES }],
    labels: {
      ...XX_INTAKE_LIFECYCLES.labels,
      significantDecisionQuestion: XX_SIGNIFICANT_QUESTION,
      significantDecisionHelp: XX_SIGNIFICANT_HELP,
    },
  },
})
