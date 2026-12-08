import type { FormField } from '@/features/forms/formSchema'
import type {
  ClockRule,
  Lifecycle,
  LifecycleTransition,
  PackManifest,
  StatePack,
} from '@/features/packs/schema'

export const XX_DA_MILESTONE = 'xx.da.milestone'
export const XX_DA_PRODUCTION = 'xx.da.production'
export const XX_MILESTONES_SET = 'xx.da.milestones_set'
export const XX_MILESTONE_MET = 'xx.da.milestone_met'
export const XX_PRODUCTION_STATED = 'xx.da.production_stated'

const ACT = (section: string, act = 'Permit Act') => ({
  label: `Vellmora ${act} ${section}`,
  url: 'https://laws.example/vellmora/permit-act',
})

const baseClock = {
  kind: 'clock',
  version: 1,
  clockType: 'action_due',
  whose: 'third_party',
  direction: 'after',
  consequence: { kind: 'none_stated', text: 'The case shows the date as missed.' },
  extension: { allowed: false, note: 'No extension.' },
  waivable: false,
  overridePolicy: { policy: 'fixed' },
} as const

export const MILESTONE_CLOCK: ClockRule = {
  ...baseClock,
  key: XX_DA_MILESTONE,
  label: 'Development agreement milestone',
  citation: ACT('20'),
  startEvent: XX_MILESTONES_SET,
  length: { unit: 'stated_date' },
  satisfiedBy: [XX_MILESTONE_MET],
}

export const PRODUCTION_CLOCK: ClockRule = {
  ...baseClock,
  key: XX_DA_PRODUCTION,
  label: 'Records production date',
  citation: ACT('4', 'Records Act'),
  startEvent: XX_PRODUCTION_STATED,
  length: {
    unit: 'from_payload',
    transition: 'state_production',
    field: 'produce_by',
    ceiling: { unit: 'business_days', value: 25 },
  },
}

export function field(key: string, label: string, type: FormField['type']): FormField {
  return { key, label, type, required: true }
}

export function recordOnly(
  key: string,
  label: string,
  extraFields: FormField[],
  rest: Partial<LifecycleTransition> = {},
): LifecycleTransition {
  return {
    key,
    label,
    from: 'in_force',
    action: { type: 'staff_action', extraFields },
    actors: ['official'],
    citation: ACT('20'),
    ...rest,
  }
}

export function agreementLifecycle(
  key: string,
  transitions: LifecycleTransition[],
  clockRules: string[],
): Lifecycle {
  return {
    key,
    version: 1,
    caseKind: 'enforcement_case',
    initial: 'in_force',
    states: [
      { key: 'in_force', label: 'In force', category: 'open' },
      { key: 'ended', label: 'Ended', category: 'closed_other', terminal: true },
    ],
    transitions: [
      ...transitions,
      {
        key: 'end',
        label: 'End',
        from: 'in_force',
        to: 'ended',
        action: { type: 'staff_action' },
        actors: ['official'],
      },
    ],
    clockRules,
  }
}

export const XX_AGREEMENT = agreementLifecycle(
  'xx.agreement',
  [
    recordOnly(
      'set_milestones',
      'Set the milestones',
      [field('milestones', 'Milestones', 'textarea')],
      {
        effects: [{ type: 'start_clocks_from_list', rule: XX_DA_MILESTONE, field: 'milestones' }],
      },
    ),
    recordOnly('meet_milestone', 'Meet a milestone', [field('milestone', 'Milestone', 'text')], {
      instanceField: 'milestone',
      emits: [XX_MILESTONE_MET],
    }),
    recordOnly(
      'state_production',
      'State a production date',
      [field('produce_by', 'Produce by', 'date')],
      { emits: [XX_PRODUCTION_STATED] },
    ),
  ],
  [XX_DA_MILESTONE, XX_DA_PRODUCTION],
)

export function withClockStartRules(
  pack: StatePack,
  rules: ClockRule[],
  events: string[],
  lifecycle?: Lifecycle,
): StatePack {
  const m = pack.manifest
  const manifest: PackManifest = {
    ...m,
    rules: [...m.rules, ...rules],
    events: [...(m.events ?? []), ...events.map((key) => ({ key, label: key }))],
    lifecycles: [
      ...(m.lifecycles ?? []).filter((l) => l.key !== lifecycle?.key),
      ...(lifecycle === undefined ? [] : [lifecycle]),
    ],
  }
  return { ...pack, manifest }
}

export function withAgreement(pack: StatePack): StatePack {
  return withClockStartRules(
    pack,
    [MILESTONE_CLOCK, PRODUCTION_CLOCK],
    [XX_MILESTONES_SET, XX_MILESTONE_MET, XX_PRODUCTION_STATED],
  )
}

export const XX_ENF_LIMITATION = 'xx.enf.limitation'
export const XX_VIOLATION_RECORDED = 'xx.enf.violation_recorded'

export const LIMITATION_CLOCK: ClockRule = {
  ...baseClock,
  key: XX_ENF_LIMITATION,
  label: 'Limitation on enforcement',
  citation: ACT('22'),
  clockType: 'filing_window',
  whose: 'official',
  startEvent: XX_VIOLATION_RECORDED,
  startFrom: { field: 'violation_on' },
  length: { unit: 'months', value: 180 },
  bars: ['open_enforcement'],
  consequence: {
    kind: 'enforcement_barred',
    text: 'No enforcement may begin once fifteen years have passed since the violation.',
  },
}

export const XX_LIMITATION_CASE = agreementLifecycle(
  'xx.limitation_case',
  [
    recordOnly(
      'record_violation',
      'Record the violation',
      [field('violation_on', 'Violation began on', 'date')],
      { emits: [XX_VIOLATION_RECORDED], citation: ACT('22') },
    ),
    recordOnly('open_enforcement', 'Open enforcement', [], { citation: ACT('22') }),
  ],
  [XX_ENF_LIMITATION],
)

export function withLimitation(pack: StatePack): StatePack {
  return withClockStartRules(pack, [LIMITATION_CLOCK], [XX_VIOLATION_RECORDED])
}

export const XX_HOURS = 'xx.timed.hours'
export const XX_MAILED = 'xx.timed.mailed'
export const XX_CUTOFF = 'xx.timed.cutoff'
const HOURS_STARTED = 'xx.timed.hours_started'
const NOTICE_SENT = 'xx.timed.notice_sent'
const FILED = 'xx.timed.filed'
const START_AT = { dateField: 'filed_on', timeField: 'filed_at' }
const CALENDAR_ACT = ACT('8', 'Calendar Act')

export const HOURS_CLOCK: ClockRule = {
  ...baseClock,
  key: XX_HOURS,
  label: 'Emergency order review',
  citation: CALENDAR_ACT,
  startEvent: HOURS_STARTED,
  startAt: START_AT,
  length: { unit: 'hours', value: 48 },
}

export const MAILED_CLOCK: ClockRule = {
  ...baseClock,
  key: XX_MAILED,
  label: 'Appeal window after a mailed notice',
  citation: ACT('23'),
  clockType: 'filing_window',
  startEvent: NOTICE_SENT,
  deliveryOffset: { field: 'sent_by', unit: 'days', days: { mail: 3, hand: 0 } },
  length: { unit: 'days', value: 30 },
}

export const CUTOFF_CLOCK: ClockRule = {
  ...baseClock,
  key: XX_CUTOFF,
  label: 'Review after filing',
  citation: CALENDAR_ACT,
  startEvent: FILED,
  startAt: START_AT,
  cutoff: { minute: 17 * 60 },
  length: { unit: 'days', value: 30 },
}

const SENT_BY: FormField = {
  key: 'sent_by',
  label: 'Sent by',
  type: 'select',
  required: true,
  options: [
    { value: 'mail', label: 'Mail' },
    { value: 'hand', label: 'Hand delivery' },
  ],
}
const TIMED_FIELDS = [field('filed_on', 'Filed on', 'date'), field('filed_at', 'Filed at', 'text')]

export const XX_TIMED_CASE = agreementLifecycle(
  'xx.timed_case',
  [
    recordOnly('start_hours', 'Start the review', TIMED_FIELDS, { emits: [HOURS_STARTED] }),
    recordOnly('send_notice_by', 'Send the notice', [SENT_BY], { emits: [NOTICE_SENT] }),
    recordOnly('file_at', 'File', TIMED_FIELDS, { emits: [FILED] }),
  ],
  [XX_HOURS, XX_MAILED, XX_CUTOFF],
)

export function withTimedClocks(pack: StatePack): StatePack {
  return withClockStartRules(
    pack,
    [HOURS_CLOCK, MAILED_CLOCK, CUTOFF_CLOCK],
    [HOURS_STARTED, NOTICE_SENT, FILED],
  )
}

export const XX_INSTANCE_WINDOW = 'xx.inst.window'
const INSTANCE_OPENED = 'xx.inst.opened'

export const INSTANCE_CLOCK: ClockRule = {
  ...baseClock,
  key: XX_INSTANCE_WINDOW,
  label: 'Window per permit',
  citation: ACT('20'),
  startEvent: INSTANCE_OPENED,
  length: { unit: 'days', value: 30 },
}

export const XX_INSTANCES_CASE = agreementLifecycle(
  'xx.instances_case',
  [
    recordOnly('open_permit', 'Open a permit window', [field('permit', 'Permit', 'text')], {
      instanceField: 'permit',
      emits: [INSTANCE_OPENED],
    }),
    recordOnly('open_unkeyed', 'Open a window', [], { emits: [INSTANCE_OPENED] }),
  ],
  [XX_INSTANCE_WINDOW],
)

export function withInstanceClock(pack: StatePack): StatePack {
  return withClockStartRules(pack, [INSTANCE_CLOCK], [INSTANCE_OPENED])
}
