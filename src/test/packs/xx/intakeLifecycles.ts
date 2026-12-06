import type { ProceedingClassification, StatePack } from '@/features/packs/schema'
import { XX_EVENT_RULES } from './eventRules'
import { XX_BOARD_HEARING_KEY, XX_BOARD_HEARING_LIFECYCLE } from './hearingLifecycle'
import { XX_LAND_BOARD_KEY, XX_LAND_BOARD_LIFECYCLE } from './twoBoardDecision'
import { xxPackWith } from './variants'

export const XX_SITE_PLAN_KEY = 'xx.board_site_plan'

export const XX_REVIEW_HEARING_KEY = 'xx.board_review'

const BASE: Omit<ProceedingClassification, 'key' | 'label' | 'boardKind' | 'hearing'> = {
  mandatoryRuleKeys: [],
  abutters: null,
  noticeRequirementKeys: [],
  requiredSubsteps: [],
  directIssueAllowed: false,
  recordingRequired: false,
  appealRights: 'A decision may be appealed under Vellmora Permit Act 9.',
}

const PLANNING_CLASSIFICATION: ProceedingClassification = {
  ...BASE,
  key: XX_SITE_PLAN_KEY,
  label: 'Site plan',
  boardKind: 'land_board',
  hearing: 'optional',
  lifecycleKey: XX_LAND_BOARD_KEY,
}

const HEARING_CLASSIFICATION: ProceedingClassification = {
  ...BASE,
  key: XX_REVIEW_HEARING_KEY,
  label: 'Review',
  boardKind: 'review_panel',
  hearing: 'required',
  hearingNoticeWithoutAbutters: true,
  lifecycleKey: XX_BOARD_HEARING_KEY,
}

export const XX_INTAKE_LIFECYCLES: StatePack = xxPackWith({
  manifest: {
    ...XX_EVENT_RULES.manifest,
    classifications: [
      ...XX_EVENT_RULES.manifest.classifications,
      PLANNING_CLASSIFICATION,
      HEARING_CLASSIFICATION,
    ],
    lifecycles: [
      ...(XX_EVENT_RULES.manifest.lifecycles ?? []),
      XX_BOARD_HEARING_LIFECYCLE,
      XX_LAND_BOARD_LIFECYCLE,
    ],
  },
  pack: { ruleAreas: XX_EVENT_RULES.ruleAreas },
})
