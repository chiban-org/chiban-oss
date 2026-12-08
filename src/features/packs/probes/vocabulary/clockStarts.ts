import { makeHolidayCalendar } from '@/features/clocks/holidayCalendar'
import { localToUtc } from '@/features/inspections/zonedTime'
import { barredBy } from '@/features/lifecycle/clocks/limitation'
import { countedUnit } from '@/features/lifecycle/clocks/optionUnit'
import { payloadDue, statedFromPayload } from '@/features/lifecycle/clocks/payloadLength'
import { momentInput } from '@/features/lifecycle/clocks/startDate'
import { startMoment } from '@/features/lifecycle/clocks/startMoment'
import { activePack } from '@/features/packs/registry'
import type {
  ClockRule,
  LocalOptionCondition,
  LocalOptionsDeclaration,
  PackManifestData,
} from '@/features/packs/schema'
import { clockStartIssues } from '@/features/packs/schema/vocabulary/clockStartsIssues'
import { DEFAULT_TIME_ZONE } from '@/features/town/timeZone'
import type { CivilDate } from '@/types/civilDate'
import { type FieldProbe, probe } from '../probe'

const d = (s: string) => s as CivilDate
const TZ = DEFAULT_TIME_ZONE
const NO_HOLIDAYS = makeHolidayCalendar(() => [])
const FRIDAY = d('2027-01-15')
const PAYLOAD = {
  violation_on: '2012-01-10',
  filed_on: '2027-01-14',
  filed_at: '17:30',
  other_on: '2027-01-13',
  other_at: '09:00',
  sent_by: 'mail',
  other_by: 'hand',
  produce_by: '2027-02-01',
}
const OFFSETS = { mail: 3, hand: 1, email: 2, posting: 4 }
const PAYLOAD_LENGTH = {
  unit: 'from_payload',
  transition: 'state_production',
  field: 'produce_by',
  ceiling: { unit: 'business_days', value: 25 },
} as const

type Rule = Partial<ClockRule>

const RULE: Rule = {
  key: 'probe.start',
  startEvent: 'probe.stated',
  startFrom: { field: 'violation_on' },
  startAt: { dateField: 'filed_on', timeField: 'filed_at' },
  cutoff: { minute: 17 * 60 },
  deliveryOffset: { field: 'sent_by', unit: 'days', days: OFFSETS },
  bars: ['open_enforcement'],
  length: PAYLOAD_LENGTH,
}

function ruleProbe(mutate: (r: Rule) => Rule, observe: (r: Rule) => unknown): FieldProbe {
  return probe<Rule>({ base: () => RULE, mutate, observe })
}

function moments(r: Rule): unknown {
  const methods = ['mail', 'hand', 'email', 'posting']
  return methods.map(
    (method) =>
      startMoment(
        { at: localToUtc(FRIDAY, 17 * 60 + 30, TZ), on: FRIDAY, method },
        r,
        TZ,
        activePack().counting,
        NO_HOLIDAYS,
      ).startDate,
  )
}

function offsetMoments(r: Rule): unknown {
  const { cutoff: _cutoff, ...uncut } = r
  return moments(uncut)
}

function inputs(r: Rule): unknown {
  const { startFrom: _from, ...withoutStartFrom } = r
  return [
    momentInput(r as ClockRule, PAYLOAD, FRIDAY, TZ),
    momentInput(withoutStartFrom as ClockRule, PAYLOAD, FRIDAY, TZ),
  ]
}

function capped(r: Rule): unknown {
  const length = r.length
  if (length?.unit !== 'from_payload') return null
  return [
    payloadDue(
      d('2027-01-04'),
      d('2027-03-01'),
      length.ceiling,
      activePack().counting,
      NO_HOLIDAYS,
    ),
    statedFromPayload(length, PAYLOAD),
  ]
}

function issues(r: Rule): unknown {
  const manifest = {
    rules: [{ ...r, kind: 'clock', consequence: { kind: 'enforcement_barred', text: 't' } }],
    lifecycles: [
      {
        transitions: [
          {
            key: 'state_production',
            emits: ['probe.stated'],
            action: { type: 'staff_action', extraFields: [] },
          },
        ],
      },
    ],
  } as unknown as PackManifestData
  return clockStartIssues(manifest).filter((i) => i.includes('length names'))
}

function barred(r: Rule): unknown {
  const clock = { ruleKey: 'probe.start', status: 'running' as const, currentDue: d('2027-01-11') }
  return barredBy([clock], [{ key: 'probe.start', bars: r.bars }], 'open_enforcement', FRIDAY)
}

const withOffset = (r: Rule, days: Record<string, number>, unit = r.deliveryOffset?.unit) =>
  r.deliveryOffset === undefined || unit === undefined
    ? r
    : { ...r, deliveryOffset: { ...r.deliveryOffset, unit, days } }

const OPTION_DECL = {
  options: [
    { key: 'probe.on', kind: 'on_off', default: false },
    { key: 'probe.regime', kind: 'choice', default: 'a' },
  ],
} as unknown as LocalOptionsDeclaration
const OPTION_VALUES = { 'probe.on': true, 'probe.regime': 'a' }
const OPTION_LENGTH = {
  unit: 'days_or_business_days',
  value: 7,
  businessDaysWhen: { option: 'probe.on', is: true },
} as const

function optionProbe(businessDaysWhen: LocalOptionCondition): FieldProbe {
  return probe<typeof OPTION_LENGTH | { value: number; businessDaysWhen: LocalOptionCondition }>({
    base: () => OPTION_LENGTH,
    mutate: (l) => ({ ...l, businessDaysWhen }),
    observe: (l) => countedUnit(l, OPTION_VALUES, OPTION_DECL),
  })
}

export function probes(): Record<string, FieldProbe> {
  return {
    'clock.length.businessDaysWhen.option': optionProbe({ option: 'probe.off', is: true }),
    'clock.length.businessDaysWhen.is': optionProbe({ option: 'probe.on', is: false }),
    'clock.length.businessDaysWhen.in': optionProbe({ option: 'probe.regime', in: ['b'] }),
    'clock.bars': ruleProbe((r) => ({ ...r, bars: ['close_case'] }), barred),
    'clock.cutoff.minute': ruleProbe((r) => ({ ...r, cutoff: { minute: 1439 } }), moments),
    'clock.deliveryOffset.days.mail': ruleProbe(
      (r) => withOffset(r, { ...OFFSETS, mail: 5 }),
      moments,
    ),
    'clock.deliveryOffset.days.hand': ruleProbe(
      (r) => withOffset(r, { ...OFFSETS, hand: 5 }),
      moments,
    ),
    'clock.deliveryOffset.days.email': ruleProbe(
      (r) => withOffset(r, { ...OFFSETS, email: 5 }),
      moments,
    ),
    'clock.deliveryOffset.days.posting': ruleProbe(
      (r) => withOffset(r, { ...OFFSETS, posting: 5 }),
      moments,
    ),
    'clock.deliveryOffset.unit': ruleProbe(
      (r) => withOffset(r, OFFSETS, 'business_days'),
      offsetMoments,
    ),
    'clock.deliveryOffset.field': ruleProbe(
      (r) =>
        r.deliveryOffset === undefined
          ? r
          : { ...r, deliveryOffset: { ...r.deliveryOffset, field: 'other_by' } },
      inputs,
    ),
    'clock.startFrom.field': ruleProbe((r) => ({ ...r, startFrom: { field: 'other_on' } }), inputs),
    'clock.startAt.dateField': ruleProbe(
      (r) => ({ ...r, startAt: { dateField: 'other_on', timeField: 'filed_at' } }),
      inputs,
    ),
    'clock.startAt.timeField': ruleProbe(
      (r) => ({ ...r, startAt: { dateField: 'filed_on', timeField: 'other_at' } }),
      inputs,
    ),
    'clock.length.ceiling.unit': ruleProbe(
      (r) => ({ ...r, length: { ...PAYLOAD_LENGTH, ceiling: { unit: 'days', value: 25 } } }),
      capped,
    ),
    'clock.length.ceiling.value': ruleProbe(
      (r) => ({
        ...r,
        length: { ...PAYLOAD_LENGTH, ceiling: { unit: 'business_days', value: 5 } },
      }),
      capped,
    ),
    'clock.length.field': ruleProbe(
      (r) => ({ ...r, length: { ...PAYLOAD_LENGTH, field: 'other_on' } }),
      capped,
    ),
    'clock.length.transition': ruleProbe(
      (r) => ({ ...r, length: { ...PAYLOAD_LENGTH, transition: 'other_move' } }),
      issues,
    ),
  }
}

export const KIND_SCHEMAS = {}
export const FIELDS_WITHOUT_CONSUMER: readonly string[] = []
export const FIELDS_WITHOUT_A_SYNCHRONOUS_READER: readonly string[] = []
