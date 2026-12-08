import type {
  ClockRule,
  Lifecycle,
  LifecycleTransition,
  LinkKind,
  StatePack,
} from '@/features/packs/schema'
import { XX_FINES_PACK } from './finesPack'

const LIEN_ACT = { label: 'Vellmora Code Act 7', url: 'https://laws.example/vellmora/code-act' }

export const LIEN_OF = 'xx.lien_of'
export const FORECLOSE_AFTER = 'xx.lien.foreclose_after'
export const LIEN_LIMITATION = 'xx.lien.limitation'

export const RECORD_LIEN: LifecycleTransition = {
  key: 'record_lien',
  label: 'Record the fine as a lien',
  from: ['violation_found', 'order_issued', 'in_court', 'resolved'],
  action: {
    type: 'staff_action',
    extraFields: [
      { key: 'book', label: 'Book', type: 'text', required: true },
      { key: 'page', label: 'Page', type: 'text', required: true },
    ],
  },
  actors: ['official'],
  effects: [
    {
      type: 'record_instrument',
      instrumentKind: 'lien',
      lifecycle: 'xx.lien',
      link: LIEN_OF,
      amount: 'fine_due',
    },
  ],
  citation: LIEN_ACT,
}

export const RECORD_STATED_LIEN: LifecycleTransition = {
  ...RECORD_LIEN,
  key: 'record_stated_lien',
  label: 'Record a lien for a stated amount',
  action: {
    type: 'staff_action',
    extraFields: [
      { key: 'book', label: 'Book', type: 'text', required: true },
      { key: 'page', label: 'Page', type: 'text', required: true },
      { key: 'amount', label: 'Lien amount', type: 'money', required: true },
    ],
  },
  effects: [
    {
      type: 'record_instrument',
      instrumentKind: 'lien',
      lifecycle: 'xx.lien',
      link: LIEN_OF,
      amount: { field: 'amount' },
    },
  ],
}

export const XX_LIEN: Lifecycle = {
  key: 'xx.lien',
  version: 1,
  label: 'Code lien',
  caseKind: 'recorded_instrument',
  initial: 'recorded',
  states: [
    { key: 'recorded', label: 'Recorded', category: 'open' },
    { key: 'foreclosing', label: 'In foreclosure', category: 'active' },
    { key: 'released', label: 'Released', category: 'closed_other', terminal: true },
  ],
  transitions: [
    {
      key: 'foreclose',
      label: 'Start foreclosure',
      from: 'recorded',
      to: 'foreclosing',
      action: { type: 'staff_action' },
      actors: ['official'],
      when: { fact: 'clockDeadline', clock: FORECLOSE_AFTER, passed: true },
      citation: LIEN_ACT,
    },
    {
      key: 'release',
      label: 'Release the lien',
      from: ['recorded', 'foreclosing'],
      to: 'released',
      action: { type: 'staff_action' },
      actors: ['official'],
    },
  ],
  clockRules: [FORECLOSE_AFTER, LIEN_LIMITATION],
}

function lienClock(key: string, label: string, months: number): ClockRule {
  return {
    kind: 'clock',
    key,
    version: 1,
    label,
    citation: LIEN_ACT,
    clockType: 'exercise_by',
    whose: 'official',
    startEvent: 'received',
    length: { unit: 'months', value: months },
    direction: 'after',
    consequence: { kind: 'none_stated', text: 'The town may act on the lien.' },
    extension: { allowed: false, note: 'No extension.' },
    waivable: false,
    overridePolicy: { policy: 'fixed' },
  }
}

const LIEN_OF_KIND: LinkKind = {
  key: LIEN_OF,
  label: 'Lien of',
  shape: 'child',
  from: 'recorded_instrument',
  to: 'enforcement_case',
}

const fined = XX_FINES_PACK.manifest

function withLien(lifecycle: Lifecycle): Lifecycle {
  return lifecycle.caseKind === 'enforcement_case'
    ? { ...lifecycle, transitions: [...lifecycle.transitions, RECORD_LIEN, RECORD_STATED_LIEN] }
    : lifecycle
}

export const XX_LIEN_PACK: StatePack = {
  ...XX_FINES_PACK,
  manifest: {
    ...fined,
    rules: [
      ...fined.rules,
      lienClock(FORECLOSE_AFTER, 'Wait before foreclosing a lien', 3),
      lienClock(LIEN_LIMITATION, 'Time to foreclose a lien', 240),
    ],
    lifecycles: [...(fined.lifecycles ?? []).map(withLien), XX_LIEN],
    linkKinds: [...(fined.linkKinds ?? []), LIEN_OF_KIND],
  },
}
