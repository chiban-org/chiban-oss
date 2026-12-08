import type { ClockRule, Lifecycle, LifecycleTransition, StatePack } from '@/features/packs/schema'
import type { DisclosureRule } from '@/features/packs/schema/disclosureRules'
import { XX_PACK } from './index'
import { xxPackWith } from './variants'

export const XX_RECORDS_ACT_3 = {
  label: 'Vellmora Records Act 3',
  url: 'https://laws.example/vellmora/records-act',
}

export const XX_CASE_LIMITATION_KEY = 'xx.enf.limitation'
export const XX_INVESTIGATION_CLOSED = 'xx.investigation_closed'
export const XX_CASE_RELEASE_KEY = 'xx.enf.release_period'
export const XX_DISCLOSURE_CASE_KEY = 'xx.disclosure_case'

export const XX_CASE_LIMITATION: ClockRule = {
  kind: 'clock',
  key: XX_CASE_LIMITATION_KEY,
  version: 1,
  label: 'Limitation period on an enforcement case',
  citation: XX_RECORDS_ACT_3,
  clockType: 'action_due',
  whose: 'official',
  startEvent: 'received',
  length: { unit: 'months', value: 6 },
  direction: 'after',
  consequence: { kind: 'none_stated', text: 'The case file may be disclosed.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  overridePolicy: { policy: 'fixed' },
}

export const XX_CASE_RELEASE: ClockRule = {
  ...XX_CASE_LIMITATION,
  key: XX_CASE_RELEASE_KEY,
  label: 'Release period after an investigation closes',
  startEvent: XX_INVESTIGATION_CLOSED,
  length: { unit: 'days', value: 30 },
}

export const XX_DISCLOSURE_CASE_LIFECYCLE: Lifecycle = {
  key: XX_DISCLOSURE_CASE_KEY,
  version: 1,
  caseKind: 'enforcement_case',
  initial: 'investigating',
  states: [
    { key: 'investigating', label: 'Investigating', category: 'open' },
    { key: 'closed', label: 'Closed', category: 'closed_other', terminal: true },
  ],
  transitions: [
    {
      key: 'log_note',
      label: 'Log a note',
      from: 'investigating',
      to: 'investigating',
      action: { type: 'staff_action' },
      actors: ['official'],
    },
    {
      key: 'close_not_pursued',
      label: 'Close as not pursued',
      from: 'investigating',
      to: 'closed',
      action: { type: 'staff_action' },
      actors: ['official'],
      emits: [XX_INVESTIGATION_CLOSED],
      citation: XX_RECORDS_ACT_3,
    },
  ],
  clockRules: [XX_CASE_LIMITATION_KEY],
}

export const XX_CLOSE_NOT_PURSUED: LifecycleTransition = {
  key: 'close_not_pursued',
  label: 'Close as not pursued',
  from: 'investigating',
  to: 'closed',
  action: { type: 'staff_action' },
  actors: ['official'],
  emits: [XX_INVESTIGATION_CLOSED],
  citation: XX_RECORDS_ACT_3,
}

function withDisclosureMoves(lifecycle: Lifecycle): Lifecycle {
  if (lifecycle.caseKind !== 'enforcement_case') return lifecycle
  return {
    ...lifecycle,
    transitions: [...lifecycle.transitions, XX_CLOSE_NOT_PURSUED],
    clockRules: [XX_CASE_LIMITATION_KEY],
  }
}

export const XX_CASE_DISCLOSURE: DisclosureRule = {
  caseKind: 'enforcement_case',
  disclosable: {
    fact: 'atLeast',
    n: 1,
    of: [
      { fact: 'event', event: XX_INVESTIGATION_CLOSED, occurred: true },
      { fact: 'clock', clock: XX_CASE_LIMITATION_KEY, status: 'elapsed' },
    ],
  },
  citation: XX_RECORDS_ACT_3,
}

export const XX_DISCLOSURE_PACK: StatePack = xxPackWith({
  manifest: {
    rules: [...XX_PACK.manifest.rules, XX_CASE_LIMITATION, XX_CASE_RELEASE],
    lifecycles: [
      ...(XX_PACK.manifest.lifecycles ?? []).map(withDisclosureMoves),
      XX_DISCLOSURE_CASE_LIFECYCLE,
    ],
    events: [
      ...(XX_PACK.manifest.events ?? []),
      { key: XX_INVESTIGATION_CLOSED, label: 'Investigation closed' },
    ],
    disclosure: [XX_CASE_DISCLOSURE],
  },
})

export const XX_CASE_DEADLINE_DISCLOSURE: DisclosureRule = {
  caseKind: 'enforcement_case',
  disclosable: { fact: 'clockDeadline', clock: XX_CASE_LIMITATION_KEY, passed: false },
  citation: XX_RECORDS_ACT_3,
}

export const XX_DEADLINE_DISCLOSURE_PACK: StatePack = {
  ...XX_DISCLOSURE_PACK,
  manifest: { ...XX_DISCLOSURE_PACK.manifest, disclosure: [XX_CASE_DEADLINE_DISCLOSURE] },
}

export const XX_NO_DISCLOSURE_PACK: StatePack = {
  ...XX_DISCLOSURE_PACK,
  manifest: { ...XX_DISCLOSURE_PACK.manifest, disclosure: [] },
}
