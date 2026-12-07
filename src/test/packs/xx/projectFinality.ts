import type { ClockRule, Lifecycle, LinkKind, StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { type RouteOnNode, withRouteCases } from './routeCases'
import { XX_OPTIONAL_HEARING, XX_PB_SUBDIVISION_KEY, xxPackWith } from './variants'

const CITATION = {
  label: 'Vellmora Permit Act 22',
  url: 'https://laws.example/vellmora/permit-act',
}

export function courtWindow(
  key: string,
  label: string,
  days: number,
  start: Pick<ClockRule, 'startEvent' | 'onlyWhen'>,
): ClockRule {
  const { startEvent, onlyWhen } = start
  return {
    kind: 'clock',
    key,
    version: 1,
    label,
    citation: CITATION,
    clockType: 'filing_window',
    whose: 'third_party',
    startEvent,
    length: { unit: 'days', value: days },
    direction: 'after',
    consequence: { kind: 'appeal_untimely', text: 'The filing is late.' },
    extension: { allowed: false, note: 'The act provides no extension.' },
    waivable: false,
    ...(onlyWhen === undefined ? {} : { onlyWhen }),
    overridePolicy: { policy: 'fixed' },
  }
}

export const XX_FINAL_APPROVAL_WINDOW = courtWindow(
  'xx.appeal.after_final_approval',
  'Court appeal after final approval',
  30,
  { startEvent: 'project_final_approval' },
)
export const XX_DENIAL_WINDOW = courtWindow(
  'xx.appeal.after_denial',
  'Court appeal of a denial',
  30,
  { startEvent: 'board_vote', onlyWhen: { fact: 'outcome', in: ['denied'] } },
)
export const XX_PB_FINAL_WINDOW = courtWindow(
  'xx.appeal.after_planning_final',
  'Court appeal when the planning body gave the final approval',
  45,
  { startEvent: 'project_final_approval' },
)

export const XX_LAND_BOARD_FINAL_WINDOW = courtWindow(
  'xx.appeal.after_land_board_final',
  'Court appeal when the land board gave the final approval',
  45,
  {
    startEvent: 'project_final_approval',
    onlyWhen: { fact: 'finalReviewBoard', in: ['land_board'] },
  },
)

const WINDOW_RULES = [XX_FINAL_APPROVAL_WINDOW, XX_DENIAL_WINDOW, XX_PB_FINAL_WINDOW]
const WINDOW_KEYS = WINDOW_RULES.map((r) => r.key)
const RULES = [...XX_PACK.manifest.rules, ...WINDOW_RULES]

const APPEAL_TO_BOARD: RouteOnNode = {
  key: 'xx.projectFinality.1',
  label: CITATION.label,
  from: { node: 'administrative_decision' },
  node: 'board_appeal',
  windowRuleKey: null,
  citation: CITATION,
}

const GENERAL_ROUTES: RouteOnNode[] = [
  APPEAL_TO_BOARD,
  {
    key: 'xx.projectFinality.2',
    label: CITATION.label,
    from: { node: 'appeals_decision' },
    node: 'court_petition',
    windowRuleKey: XX_FINAL_APPROVAL_WINDOW.key,
    citation: CITATION,
  },
  {
    key: 'xx.projectFinality.3',
    label: CITATION.label,
    from: { node: 'planning_decision' },
    node: 'court_petition',
    windowRuleKey: XX_FINAL_APPROVAL_WINDOW.key,
    citation: CITATION,
  },
]

const PLANNING_FINAL_ROUTE: RouteOnNode = {
  key: 'xx.projectFinality.4',
  label: CITATION.label,
  from: { node: 'appeals_decision' },
  when: { finalReviewBoard: 'land_board', label: 'planning body gave the final approval' },
  node: 'court_petition',
  windowRuleKey: XX_PB_FINAL_WINDOW.key,
  citation: CITATION,
}

function classificationsWith(windowKeys: string[]) {
  return XX_OPTIONAL_HEARING.manifest.classifications.map((c) =>
    c.key === 'xx.board_variance' || c.key === XX_PB_SUBDIVISION_KEY
      ? {
          ...c,
          hearing: 'optional' as const,
          requiredSubsteps: [],
          mandatoryRuleKeys: [...c.mandatoryRuleKeys, ...windowKeys],
        }
      : c,
  )
}

export const XX_PROJECT_KEY = 'xx.project'
export const XX_PROJECT_MEMBER_KEY = 'xx.project_member'

export const XX_PROJECT_LIFECYCLE: Lifecycle = {
  key: XX_PROJECT_KEY,
  version: 1,
  caseKind: 'project_case',
  initial: 'open',
  states: [
    { key: 'open', label: 'Open', category: 'open' },
    {
      key: 'finally_approved',
      label: 'Finally approved',
      category: 'closed_approved',
      terminal: true,
    },
  ],
  transitions: [
    {
      key: 'final_approval',
      label: 'Last municipal approval',
      from: 'open',
      to: 'finally_approved',
      action: {
        type: 'staff_action',
        extraFields: [
          {
            key: 'final_review_board',
            label: 'Board that gave the final approval',
            type: 'select',
            required: true,
            options: [
              { value: 'land_board', label: 'Land board' },
              { value: 'review_panel', label: 'Review panel' },
            ],
          },
        ],
      },
      actors: ['official'],
      emits: ['project_final_approval'],
    },
  ],
}

export const XX_PROJECT_MEMBER: LinkKind = {
  key: XX_PROJECT_MEMBER_KEY,
  label: 'Member of the project',
  shape: 'project',
  from: 'project_case',
  to: 'application',
  delivers: {
    events: ['project_final_approval'],
    to: {
      caseKinds: ['application'],
      qualifies: { fact: 'outcome', in: ['approved', 'approved_with_conditions'] },
    },
  },
}

function finalityPack(appealRoutes: RouteOnNode[], extraRules: ClockRule[] = []): StatePack {
  const rules = [...RULES, ...extraRules]
  const pack = xxPackWith({
    manifest: {
      rules,
      classifications: classificationsWith([...WINDOW_KEYS, ...extraRules.map((r) => r.key)]),
      lifecycles: [...(XX_PACK.manifest.lifecycles ?? []), XX_PROJECT_LIFECYCLE],
      linkKinds: [...(XX_PACK.manifest.linkKinds ?? []), XX_PROJECT_MEMBER],
    },
    pack: { ruleAreas: [{ title: 'All rules', rules }] },
  })
  return withRouteCases(pack, appealRoutes)
}

export const XX_PROJECT_FINALITY = finalityPack(GENERAL_ROUTES)
export const XX_PROJECT_FINALITY_BY_BOARD = finalityPack([...GENERAL_ROUTES, PLANNING_FINAL_ROUTE])
export const XX_PROJECT_FINALITY_BOARD_WINDOW = finalityPack(GENERAL_ROUTES, [
  XX_LAND_BOARD_FINAL_WINDOW,
])

const BY_OUTCOME_ROUTES: RouteOnNode[] = [
  APPEAL_TO_BOARD,
  {
    key: 'xx.projectFinality.5',
    label: CITATION.label,
    from: { node: 'appeals_decision' },
    when: { outcome: 'granted', label: 'approved' },
    node: 'court_petition',
    windowRuleKey: XX_FINAL_APPROVAL_WINDOW.key,
    citation: CITATION,
  },
  {
    key: 'xx.projectFinality.6',
    label: CITATION.label,
    from: { node: 'appeals_decision' },
    when: { outcome: 'denied', label: 'denied' },
    node: 'court_petition',
    windowRuleKey: XX_DENIAL_WINDOW.key,
    citation: CITATION,
  },
  {
    key: 'xx.projectFinality.7',
    label: CITATION.label,
    from: { node: 'planning_decision' },
    node: 'court_petition',
    windowRuleKey: XX_FINAL_APPROVAL_WINDOW.key,
    citation: CITATION,
  },
]

export const XX_PROJECT_FINALITY_BY_OUTCOME = finalityPack(BY_OUTCOME_ROUTES)
