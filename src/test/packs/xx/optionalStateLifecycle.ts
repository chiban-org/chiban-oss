import type {
  Lifecycle,
  LifecycleTransition,
  ProceedingClassification,
  StatePack,
} from '@/features/packs/schema'
import { XX_APP_LIFECYCLES } from './appLifecycles'
import { XX_SR_CITATION } from './lifecycleRules'
import { xxPackWith } from './variants'

export const XX_OPTIONAL_KEY = 'xx.optional_case'
export const XX_OPTIONAL_CLASSIFICATION_KEY = 'xx.optional_case'
export const XX_OPTIONAL_TYPE_KEY = 'OPT'
export const XX_SITE_VISIT_SKIPPABLE_SWITCH = 'xx.site_visit_skippable'

const STAFF = { type: 'staff_action' as const }
const OPEN_STATES = ['submitted', 'staff_review', 'site_visit', 'under_review']

function move(
  key: string,
  label: string,
  from: string | string[],
  to: LifecycleTransition['to'],
  patch: Partial<LifecycleTransition> = {},
): LifecycleTransition {
  return { key, label, from, to, action: STAFF, actors: ['official'], ...patch }
}

export const XX_OPTIONAL_LIFECYCLE: Lifecycle = {
  key: XX_OPTIONAL_KEY,
  version: 1,
  caseKind: 'application',
  initial: 'submitted',
  states: [
    { key: 'submitted', label: 'Submitted', category: 'intake' },
    {
      key: 'staff_review',
      label: 'Staff review',
      category: 'open',
      optional: { bypass: 'skip_staff_review' },
    },
    {
      key: 'site_visit',
      label: 'Site visit',
      category: 'open',
      optional: { bypass: 'skip_site_visit' },
    },
    { key: 'under_review', label: 'Under review', category: 'open' },
    { key: 'decided', label: 'Decided', category: 'closed_approved', terminal: true },
    { key: 'denied', label: 'Denied', category: 'closed_denied', terminal: true },
    { key: 'withdrawn', label: 'Withdrawn', category: 'closed_other', terminal: true },
  ],
  transitions: [
    move('to_staff_review', 'Send to staff review', 'submitted', 'staff_review'),
    move('skip_staff_review', 'Skip staff review', 'submitted', 'under_review'),
    move('to_site_visit', 'Send to a site visit', ['submitted', 'staff_review'], 'site_visit'),
    move('skip_site_visit', 'Skip the site visit', 'submitted', 'under_review', {
      requiresSwitch: XX_SITE_VISIT_SKIPPABLE_SWITCH,
    }),
    move('visit_done', 'Finish the site visit', 'site_visit', 'under_review'),
    move(
      'decide',
      'Decide',
      'under_review',
      { approved: 'decided', denied: 'denied' },
      {
        action: { type: 'staff_action', outcomes: ['approved', 'denied'] },
        citation: XX_SR_CITATION,
      },
    ),
    move('withdraw', 'Withdraw', OPEN_STATES, 'withdrawn'),
  ],
}

export const XX_OPTIONAL_CLASSIFICATION: ProceedingClassification = {
  key: XX_OPTIONAL_CLASSIFICATION_KEY,
  label: 'Optional states case',
  mandatoryRuleKeys: [],
  boardKind: null,
  abutters: null,
  noticeRequirementKeys: [],
  requiredSubsteps: [],
  directIssueAllowed: false,
  hearing: 'optional',
  recordingRequired: false,
  appealRights: 'A decision may be appealed under Vellmora Permit Act 9.',
  lifecycleKey: XX_OPTIONAL_KEY,
}

const BASE = XX_APP_LIFECYCLES.manifest

export const XX_OPTIONAL_STATES: StatePack = xxPackWith({
  manifest: {
    ...BASE,
    classifications: [...BASE.classifications, XX_OPTIONAL_CLASSIFICATION],
    lifecycles: [...(BASE.lifecycles ?? []), XX_OPTIONAL_LIFECYCLE],
    switches: [
      ...(BASE.switches ?? []),
      { key: XX_SITE_VISIT_SKIPPABLE_SWITCH, label: 'Site visit may be skipped', default: false },
    ],
  },
  pack: { ruleAreas: XX_APP_LIFECYCLES.ruleAreas },
})
