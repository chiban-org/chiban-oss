import type {
  Lifecycle,
  LifecycleState,
  LifecycleTransition,
  LinkKind,
  OnlyWhen,
} from '@/features/packs/schema'
import {
  XX_CT_CLOCKS,
  XX_CT_EXTENSION_KIND,
  XX_CT_HEARING_CLOSED,
  XX_CT_HEARING_OPENED,
  XX_CT_WETLANDS_ACT,
  XX_CT_WETLANDS_LINK,
  XX_CT_ZONING_ACT,
} from './connecticutRules'

export const XX_CT_ZONING_LIFECYCLE_KEY = 'xx.ct_zoning'
export const XX_CT_WETLANDS_LIFECYCLE_KEY = 'xx.ct_wetlands'
export const XX_CT_EXTENSION_DAYS = 'extension_days'

export const XX_CT_WETLANDS_CLOSED: OnlyWhen = {
  fact: 'linked',
  link: XX_CT_WETLANDS_LINK,
  quantifier: 'all',
  match: { direction: 'outgoing', inCategory: ['closed_approved', 'closed_denied'] },
}

export const XX_CT_WETLANDS_LINK_KIND: LinkKind = {
  key: XX_CT_WETLANDS_LINK,
  label: 'Inland wetlands application',
  shape: 'prerequisite',
  from: 'application',
  to: 'application',
}

function extendMove(key: string, from: string, clock: string): LifecycleTransition {
  return {
    key,
    label: 'Record an extension the applicant consents to',
    from,
    action: {
      type: 'staff_action',
      extraFields: [
        { key: XX_CT_EXTENSION_DAYS, label: 'Days of extension', type: 'integer', required: true },
      ],
    },
    actors: ['applicant', 'official'],
    effects: [
      {
        type: 'extend_clock',
        clock,
        kind: XX_CT_EXTENSION_KIND,
        daysField: XX_CT_EXTENSION_DAYS,
      },
    ],
    citation: XX_CT_ZONING_ACT,
  }
}

function hearingMove(
  move: Pick<LifecycleTransition, 'key' | 'label' | 'from' | 'to' | 'emits'>,
): LifecycleTransition {
  return {
    ...move,
    action: { type: 'staff_action' },
    actors: ['official'],
    citation: XX_CT_ZONING_ACT,
  }
}

function boardDecide(
  boardKind: string,
  from: string,
  extra: Pick<LifecycleTransition, 'citation' | 'when'>,
): LifecycleTransition {
  return {
    key: 'decide',
    label: 'Decide the application',
    from,
    to: { approved: 'approved', denied: 'denied' },
    action: { type: 'body_vote', outcomes: ['approved', 'denied'] },
    actors: [boardKind],
    purpose: 'decide',
    ...extra,
  }
}

const DECIDED_STATES: LifecycleState[] = [
  { key: 'approved', label: 'Approved', category: 'closed_approved', terminal: true },
  { key: 'denied', label: 'Denied', category: 'closed_denied', terminal: true },
]

export const XX_CT_ZONING_LIFECYCLE: Lifecycle = {
  key: XX_CT_ZONING_LIFECYCLE_KEY,
  version: 1,
  caseKind: 'application',
  initial: 'filed',
  states: [
    { key: 'filed', label: 'Filed', category: 'intake' },
    { key: 'in_hearing', label: 'Public hearing open', category: 'open' },
    { key: 'deliberating', label: 'Hearing closed, awaiting decision', category: 'open' },
    ...DECIDED_STATES,
  ],
  transitions: [
    extendMove('extend_hearing_start', 'filed', XX_CT_CLOCKS.hearingStart),
    hearingMove({
      key: 'open_hearing',
      label: 'Open the public hearing',
      from: 'filed',
      to: 'in_hearing',
      emits: [XX_CT_HEARING_OPENED],
    }),
    extendMove('extend_hearing_close', 'in_hearing', XX_CT_CLOCKS.hearingClose),
    hearingMove({
      key: 'close_hearing',
      label: 'Close the public hearing',
      from: 'in_hearing',
      to: 'deliberating',
      emits: [XX_CT_HEARING_CLOSED],
    }),
    extendMove('extend_decision', 'deliberating', XX_CT_CLOCKS.decision),
    boardDecide('land_board', 'deliberating', {
      citation: XX_CT_ZONING_ACT,
      when: XX_CT_WETLANDS_CLOSED,
    }),
  ],
}

export const XX_CT_WETLANDS_LIFECYCLE: Lifecycle = {
  key: XX_CT_WETLANDS_LIFECYCLE_KEY,
  version: 1,
  caseKind: 'application',
  initial: 'filed',
  states: [{ key: 'filed', label: 'Filed', category: 'open' }, ...DECIDED_STATES],
  transitions: [boardDecide('review_panel', 'filed', { citation: XX_CT_WETLANDS_ACT })],
}
