import type {
  AppealRoute,
  FactCondition,
  Lifecycle,
  LifecycleTransition,
  ProceedingClassification,
  StatePack,
} from '@/features/packs/schema'
import { XX_BOARD_HEARING_LIFECYCLE } from '../hearingLifecycle'
import { XX_INTAKE_LIFECYCLES } from '../intakeLifecycles'
import { XX_APPEAL_OF } from '../phaseFourFields'
import { xxPackWith } from '../variants'

export const XX_CLASS_HEARING_KEY = 'xx.class_hearing'
export const XX_CLASS_REVIEW = 'xx.class_review'
export const XX_CLASS_APPEAL_KEY = 'xx.class_appeal'
export const XX_QUASI_JUDICIAL_ROUTE = 'xx.quasi_judicial_review'
export const XX_LEGISLATIVE_ROUTE = 'xx.legislative_review'

const ACT = 'https://laws.example/vellmora/permit-act'
const cite = (section: string) => ({ label: `Vellmora Permit Act ${section}`, url: ACT })

const AMEND_TEXT: LifecycleTransition = {
  key: 'amend_text',
  label: 'Amend the text',
  from: 'decided',
  to: 'decided',
  action: { type: 'staff_action' },
  actors: ['official'],
  decisionClass: 'legislative',
  citation: cite('43'),
}

const RETRACT_AMENDMENT: LifecycleTransition = {
  key: 'retract_amendment',
  label: 'Retract the amendment',
  from: 'decided',
  action: { type: 'staff_action' },
  actors: ['official'],
  effects: [{ type: 'supersede', transitions: ['amend_text'] }],
}

const RECORD_COMMENTS: LifecycleTransition = {
  key: 'record_comments',
  label: 'Record the written comment period',
  from: 'submitted',
  action: { type: 'comment_period' },
  actors: ['official'],
  citation: cite('47'),
}

const RECORD_HEARING: LifecycleTransition = {
  key: 'record_hearing',
  label: 'Record a further hearing',
  from: 'under_review',
  action: { type: 'hearing' },
  actors: ['official'],
  citation: cite('47'),
}

const CLASS_HEARING: Lifecycle = {
  ...XX_BOARD_HEARING_LIFECYCLE,
  key: XX_CLASS_HEARING_KEY,
  transitions: [
    ...XX_BOARD_HEARING_LIFECYCLE.transitions.map(
      (t): LifecycleTransition =>
        t.key === 'decide'
          ? {
              ...t,
              decisionClass: 'quasi_judicial',
              effects: [{ type: 'add_decision_node', kind: 'appeals_decision' }],
            }
          : t,
    ),
    AMEND_TEXT,
    RETRACT_AMENDMENT,
    RECORD_COMMENTS,
    RECORD_HEARING,
  ],
}

const CLASS_REVIEW: ProceedingClassification = {
  key: XX_CLASS_REVIEW,
  label: 'Class review',
  boardKind: 'review_panel',
  hearing: 'required',
  hearingNoticeWithoutAbutters: true,
  lifecycleKey: XX_CLASS_HEARING_KEY,
  mandatoryRuleKeys: [],
  abutters: null,
  noticeRequirementKeys: [],
  requiredSubsteps: [],
  directIssueAllowed: false,
  recordingRequired: false,
  appealRights: 'A decision may be appealed under Vellmora Permit Act 9.',
}

function classAppeal(acceptWhen: FactCondition | FactCondition[]): Lifecycle {
  return {
    key: XX_CLASS_APPEAL_KEY,
    version: 1,
    caseKind: 'appeal',
    initial: 'lodged',
    states: [
      { key: 'lodged', label: 'Lodged', category: 'intake' },
      { key: 'filed', label: 'Filed', category: 'open' },
      { key: 'accepted', label: 'Accepted', category: 'open' },
      { key: 'withdrawn', label: 'Withdrawn', category: 'closed_other', terminal: true },
    ],
    transitions: [
      {
        key: 'file',
        label: 'File the appeal',
        from: 'lodged',
        to: 'filed',
        action: { type: 'staff_action' },
        actors: ['official'],
      },
      {
        key: 'accept_appeal',
        label: 'Accept the appeal',
        from: 'filed',
        to: 'accepted',
        action: { type: 'staff_action' },
        actors: ['official'],
        when: acceptWhen,
        citation: cite('47'),
      },
      {
        key: 'withdraw',
        label: 'Withdraw',
        from: ['filed', 'accepted'],
        to: 'withdrawn',
        action: { type: 'staff_action' },
        actors: ['official'],
        purpose: 'withdraw',
      },
    ],
  }
}

function classRoute(
  key: string,
  decisionClass: 'quasi_judicial' | 'legislative',
  label: string,
): AppealRoute {
  return {
    key,
    label,
    from: { node: 'appeals_decision' },
    when: { decisionClass: [decisionClass], label },
    lifecycle: XX_CLASS_APPEAL_KEY,
    linkKind: XX_APPEAL_OF.key,
    openWith: 'file',
    node: 'court_petition',
    windowRuleKey: null,
    citation: cite('43'),
  }
}

export const XX_CLASS_ROUTES: AppealRoute[] = [
  classRoute(XX_QUASI_JUDICIAL_ROUTE, 'quasi_judicial', 'a quasi-judicial decision'),
  classRoute(XX_LEGISLATIVE_ROUTE, 'legislative', 'a legislative decision'),
]

export const QUASI_JUDICIAL_PARENT: FactCondition = {
  fact: 'decisionClass',
  of: 'parent_decision',
  in: ['quasi_judicial'],
}

const BASE = XX_INTAKE_LIFECYCLES.manifest

export function classAppealsWith(acceptWhen: FactCondition | FactCondition[]): StatePack {
  return xxPackWith({
    manifest: {
      ...BASE,
      classifications: [...BASE.classifications, CLASS_REVIEW],
      lifecycles: [...(BASE.lifecycles ?? []), CLASS_HEARING, classAppeal(acceptWhen)],
      linkKinds: [...(BASE.linkKinds ?? []), XX_APPEAL_OF],
    },
    pack: { ruleAreas: XX_INTAKE_LIFECYCLES.ruleAreas, appealRoutes: XX_CLASS_ROUTES },
  })
}

export const XX_CLASS_APPEALS = classAppealsWith(QUASI_JUDICIAL_PARENT)

export const XX_STANDING_APPEALS = classAppealsWith({
  fact: 'participated',
  who: 'appellant',
  in: 'parent',
})

function withoutDecideEffects(l: Lifecycle): Lifecycle {
  if (l.key !== XX_CLASS_HEARING_KEY) return l
  return {
    ...l,
    transitions: l.transitions.map((t) => (t.key === 'decide' ? { ...t, effects: [] } : t)),
  }
}

export const XX_FORM_CLASS_APPEALS: StatePack = {
  ...XX_CLASS_APPEALS,
  manifest: {
    ...XX_CLASS_APPEALS.manifest,
    lifecycles: (XX_CLASS_APPEALS.manifest.lifecycles ?? []).map(withoutDecideEffects),
  },
}
