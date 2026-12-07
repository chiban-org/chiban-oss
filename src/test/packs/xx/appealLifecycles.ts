import type {
  AppealRoute,
  ClockRule,
  Lifecycle,
  PackRule,
  StatePack,
} from '@/features/packs/schema'
import {
  XX_BOARD_APPEAL,
  XX_COURT_PETITION,
  XX_REHEARING,
  XX_REHEARING_VOTED,
  xxAppealCite,
} from './appealCaseLifecycles'
import { XX_BOARD_HEARING_KEY } from './hearingLifecycle'
import { XX_PACK } from './index'
import { xxPackWith } from './variants'

const cite = xxAppealCite

export const XX_APPEAL_OF = 'xx.appeal_of'
export const XX_HEARD_AS = 'xx.heard_as'
export const XX_APPEAL_HOLD = 'xx.appeal_hold'
export const XX_REHEARING_WINDOW = 'xx.appeal.rehearing'
export const XX_ZBA_COURT_WINDOW = 'xx.appeal.zba_court'

function appealWindow(key: string, label: string, startEvent: ClockRule['startEvent']): ClockRule {
  return {
    kind: 'clock',
    key,
    version: 1,
    label,
    citation: cite('4'),
    clockType: 'filing_window',
    whose: 'third_party',
    startEvent,
    length: { unit: 'days', value: 30 },
    direction: 'after',
    consequence: { kind: 'appeal_untimely', text: 'The filing is late.' },
    extension: { allowed: false, note: 'The act provides no extension.' },
    waivable: false,
    overridePolicy: { policy: 'fixed' },
  }
}

const REHEARING_WINDOW = appealWindow(XX_REHEARING_WINDOW, 'Motion for rehearing', 'board_vote')
const ZBA_COURT_WINDOW: ClockRule = {
  ...appealWindow(XX_ZBA_COURT_WINDOW, 'Court appeal after a denied rehearing', XX_REHEARING_VOTED),
  onlyWhen: { fact: 'outcome', in: ['rehearing_denied'] },
}

function route(
  key: string,
  from: AppealRoute['from'],
  to: { lifecycle: string; node: AppealRoute['node']; window: string | null },
): AppealRoute {
  return {
    key,
    label: cite(key).label,
    from,
    lifecycle: to.lifecycle,
    linkKind: XX_APPEAL_OF,
    openWith: 'file',
    node: to.node,
    windowRuleKey: to.window,
    citation: cite('4'),
  }
}

export const XX_APPEAL_ROUTES: AppealRoute[] = [
  {
    ...route(
      'xx.admin_to_board',
      { node: 'administrative_decision' },
      { lifecycle: XX_BOARD_APPEAL.key, node: 'board_appeal', window: null },
    ),
    excludedClassifications: ['xx.excluded'],
    admittedWhileHeld: true,
  },
  route(
    'xx.issuance_appeal',
    { transitions: ['issue', 'issue_at_counter'] },
    { lifecycle: XX_BOARD_APPEAL.key, node: null, window: null },
  ),
  route(
    'xx.zba_rehearing',
    { node: 'appeals_decision' },
    { lifecycle: XX_REHEARING.key, node: 'rehearing_motion', window: XX_REHEARING_WINDOW },
  ),
  route(
    'xx.zba_court',
    { node: 'appeals_decision' },
    { lifecycle: XX_COURT_PETITION.key, node: 'court_petition', window: XX_ZBA_COURT_WINDOW },
  ),
  {
    ...route(
      'xx.zba_court_after_rehearing',
      { node: 'rehearing_outcome' },
      { lifecycle: XX_COURT_PETITION.key, node: 'court_petition', window: XX_ZBA_COURT_WINDOW },
    ),
    when: { outcome: 'denied', label: 'rehearing denied' },
  },
  {
    ...route(
      'xx.pb_court_after_zba',
      { node: 'rehearing_outcome' },
      { lifecycle: XX_COURT_PETITION.key, node: 'court_petition', window: XX_ZBA_COURT_WINDOW },
    ),
    when: { outcome: 'denied', linkedComponent: true, label: 'denied on a linked component' },
  },
]

const base = XX_PACK.manifest
const RULES: PackRule[] = [...base.rules, REHEARING_WINDOW, ZBA_COURT_WINDOW]

function withDecisionNode(l: Lifecycle): Lifecycle {
  if (l.key !== XX_BOARD_HEARING_KEY) return l
  return {
    ...l,
    transitions: l.transitions.map((t) =>
      t.key === 'decide'
        ? { ...t, effects: [{ type: 'add_decision_node', kind: 'appeals_decision' }] }
        : t,
    ),
  }
}

export const XX_APPEAL_CASES: StatePack = xxPackWith({
  manifest: {
    rules: RULES,
    classifications: base.classifications.map((c) =>
      c.key === 'xx.board_variance'
        ? {
            ...c,
            mandatoryRuleKeys: [...c.mandatoryRuleKeys, XX_REHEARING_WINDOW, XX_ZBA_COURT_WINDOW],
          }
        : c,
    ),
    lifecycles: [
      ...(base.lifecycles ?? []).map(withDecisionNode),
      XX_BOARD_APPEAL,
      XX_REHEARING,
      XX_COURT_PETITION,
    ],
    linkKinds: [
      ...(base.linkKinds ?? []),
      {
        key: XX_APPEAL_OF,
        label: 'Appeal of',
        shape: 'child',
        from: 'appeal',
        to: 'application',
        targetsMove: true,
        mayReopen: true,
      },
      { key: XX_HEARD_AS, label: 'Heard as', shape: 'heard_as', from: 'appeal', to: 'application' },
    ],
    events: [
      ...(base.events ?? []),
      { key: XX_REHEARING_VOTED, label: 'Board voted on a rehearing motion' },
    ],
    holdKinds: [
      ...(base.holdKinds ?? []),
      {
        key: XX_APPEAL_HOLD,
        label: 'Held pending appeal',
        admitsAppeals: false,
        citation: cite('6'),
      },
    ],
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }], appealRoutes: XX_APPEAL_ROUTES },
})
