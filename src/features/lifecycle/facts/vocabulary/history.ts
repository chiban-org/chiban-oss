import { z } from 'zod'
import { type CaseKind, CaseKindSchema } from '@/features/lifecycle/caseRef'
import { EventKeySchema } from '@/features/packs/schema/startEvents'
import { STATE_CATEGORIES, type StateCategory } from '@/features/packs/schema/stateCategories'
import { addDays, addMonthsClamped, type CivilDate, compareCivil } from '@/types/civilDate'
import { BOUND_FIELDS, boundsText, type CountBounds, hasBound, NO_BOUND } from './count'

export const HISTORY_MATCHES = [
  'parcel',
  'adjacent_parcel',
  'respondent',
  'requester',
  'registered_party',
] as const
export type HistoryMatch = (typeof HISTORY_MATCHES)[number]

export interface HistoryWhere {
  inCategory?: StateCategory[]
  event?: string
}

export interface HistoryWithin {
  days?: number
  months?: number
  calendarYear?: true
}

interface OverOtherCases {
  kinds: CaseKind[]
  where?: HistoryWhere
  within?: HistoryWithin
}

export interface HistoryFact extends OverOtherCases {
  fact: 'history'
  match: HistoryMatch
  role?: string
  toleranceFt?: number
  count: CountBounds
}

export interface SumFact extends OverOtherCases, CountBounds {
  fact: 'sum'
  quantity: string
  match: 'parcel'
}

export const DWELLING_UNITS = 'dwellingUnits'

const WhereSchema = z
  .strictObject({
    inCategory: z.array(z.enum(STATE_CATEGORIES)).min(1).optional(),
    event: EventKeySchema.optional(),
  })
  .refine((w) => w.inCategory !== undefined || w.event !== undefined, {
    message: 'a where names inCategory or event',
  })

const WithinSchema = z
  .strictObject({
    days: z.number().int().positive().optional(),
    months: z.number().int().positive().optional(),
    calendarYear: z.literal(true).optional(),
  })
  .refine((w) => [w.days, w.months, w.calendarYear].filter((v) => v !== undefined).length === 1, {
    message: 'a window names exactly one of days, months and calendarYear',
  })

const OTHER_CASE_FIELDS = {
  kinds: z.array(CaseKindSchema).min(1),
  where: WhereSchema.optional(),
  within: WithinSchema.optional(),
}

export const HistoryFactSchema = z
  .strictObject({
    fact: z.literal('history'),
    match: z.enum(HISTORY_MATCHES),
    role: z.string().min(1).optional(),
    toleranceFt: z.number().min(0).optional(),
    count: z.strictObject(BOUND_FIELDS).refine(hasBound, NO_BOUND),
    ...OTHER_CASE_FIELDS,
  })
  .refine((h) => h.toleranceFt === undefined || h.match === 'adjacent_parcel', {
    message: 'a history names toleranceFt only when it matches an adjacent parcel',
  })
  .refine((h) => (h.role !== undefined) === (h.match === 'registered_party'), {
    message: 'a history names a role exactly when it matches a registered party',
  })

export const SumFactSchema = z
  .strictObject({
    fact: z.literal('sum'),
    quantity: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]*$/),
    match: z.literal('parcel'),
    ...OTHER_CASE_FIELDS,
    ...BOUND_FIELDS,
  })
  .refine(hasBound, NO_BOUND)

export interface Candidate {
  on: CivilDate
  quantity?: number
}

function windowStart(reference: CivilDate, within: HistoryWithin): CivilDate {
  if (within.calendarYear === true) return `${reference.slice(0, 4)}-01-01` as CivilDate
  if (within.days !== undefined) return addDays(reference, -within.days)
  return addMonthsClamped(reference, -(within.months ?? 0))
}

export function keptCandidates(
  candidates: readonly Candidate[],
  within: HistoryWithin | undefined,
  reference: CivilDate | null,
): Candidate[] {
  if (within === undefined) return [...candidates]
  if (reference === null) return []
  const start = windowStart(reference, within)
  return candidates.filter(
    (c) => compareCivil(start, c.on) <= 0 && compareCivil(c.on, reference) <= 0,
  )
}

export function totalOf(candidates: readonly Candidate[]): number {
  return candidates.reduce((sum, c) => sum + (c.quantity ?? 0), 0)
}

const MATCH_TEXT: Record<HistoryMatch, string> = {
  parcel: 'on the same parcel',
  adjacent_parcel: 'on an adjacent parcel',
  respondent: 'against the same respondent',
  requester: 'from the same requester',
  registered_party: 'with the same registered party',
}

function kindsText(kinds: readonly CaseKind[]): string {
  return kinds.map((k) => k.replaceAll('_', ' ')).join(' or ')
}

function whereText(where: HistoryWhere | undefined): string {
  if (where === undefined) return ''
  const parts = [
    ...(where.inCategory === undefined
      ? []
      : [`that are ${where.inCategory.map((c) => c.replaceAll('_', ' ')).join(' or ')}`]),
    ...(where.event === undefined ? [] : [`with ${where.event}`]),
  ]
  return ` ${parts.join(' and ')}`
}

function withinText(within: HistoryWithin | undefined): string {
  if (within === undefined) return ''
  if (within.calendarYear === true) return ' in the calendar year of the move'
  const n = within.days ?? within.months ?? 0
  const unit = within.days !== undefined ? 'day' : 'month'
  return ` in the ${n} ${unit}${n === 1 ? '' : 's'} before the move`
}

function matchText(fact: HistoryFact): string {
  if (fact.match === 'registered_party') {
    return `with the same registered party as ${fact.role ?? 'the case'}`
  }
  if (fact.match !== 'adjacent_parcel' || fact.toleranceFt === undefined) {
    return MATCH_TEXT[fact.match]
  }
  return `${MATCH_TEXT.adjacent_parcel} within ${fact.toleranceFt} feet`
}

export function historyText(fact: HistoryFact): string {
  const counted = `${boundsText(fact.count)} other ${kindsText(fact.kinds)} cases`
  return `${counted} ${matchText(fact)}${whereText(fact.where)}${withinText(fact.within)}`
}

export function sumText(fact: SumFact): string {
  const cases = `other ${kindsText(fact.kinds)} cases ${MATCH_TEXT.parcel}`
  const total = boundsText(fact) === 'no' ? 'no more than 0' : boundsText(fact)
  return `the ${fact.quantity} of ${cases}${whereText(fact.where)}${withinText(fact.within)} totals ${total}`
}
