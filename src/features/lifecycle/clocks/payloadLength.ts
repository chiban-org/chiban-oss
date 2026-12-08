import { eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { caseEvents, caseTransitions } from '@/db/schema'
import { computeDue } from '@/features/clocks/computeDue'
import type { HolidayCalendar } from '@/features/clocks/holidayCalendar'
import { computeRuleDue } from '@/features/clocks/ruleEngine'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import type { ClockRule, CountingPolicy } from '@/features/packs/schema'
import {
  addDays,
  type CivilDate,
  compareCivil,
  daysBetween,
  parseCivilDate,
} from '@/types/civilDate'

export interface PayloadCeiling {
  unit: 'days' | 'business_days' | 'months'
  value: number
}

export interface PayloadLength {
  unit: 'from_payload'
  transition: string
  field: string
  ceiling: PayloadCeiling
}

export function payloadField(payload: Readonly<Record<string, unknown>>, key: string): unknown {
  return new Map(Object.entries(payload)).get(key)
}

export function payloadDate(
  payload: Readonly<Record<string, unknown>>,
  key: string,
): CivilDate | null {
  const value = payloadField(payload, key)
  if (typeof value !== 'string') return null
  const parsed = parseCivilDate(value)
  return parsed.ok ? parsed.value : null
}

export function earlierDate(a: CivilDate, b: CivilDate): CivilDate {
  return compareCivil(a, b) === 1 ? b : a
}

export function payloadDue(
  start: CivilDate,
  stated: CivilDate,
  ceiling: PayloadCeiling,
  counting: CountingPolicy,
  holidays: HolidayCalendar,
): CivilDate {
  const capped = computeDue({
    start,
    length: ceiling,
    direction: 'after',
    clockType: 'action_due',
    holidays,
    policy: counting,
  })
  return earlierDate(stated, capped.due)
}

export function statedFromPayload(
  length: Pick<PayloadLength, 'field'>,
  payload: Readonly<Record<string, unknown>>,
): CivilDate | null {
  return payloadDate(payload, length.field)
}

export async function payloadOfSeq(
  tx: DbOrTx,
  seq: number | undefined,
): Promise<Readonly<Record<string, unknown>>> {
  if (seq === undefined) return {}
  const [row] = await tx
    .select({ payload: caseTransitions.payload })
    .from(caseEvents)
    .innerJoin(caseTransitions, eq(caseTransitions.id, caseEvents.sourceId))
    .where(eq(caseEvents.seq, seq))
  const payload = row?.payload
  return typeof payload === 'object' && payload !== null
    ? (payload as Readonly<Record<string, unknown>>)
    : {}
}

export interface PayloadStart {
  rule: ClockRule
  statedDue?: CivilDate
}

export async function payloadStart(
  tx: DbOrTx,
  rule: ClockRule,
  start: { onDate: CivilDate; startedByEventSeq?: number; calendar: TownCalendar },
): Promise<PayloadStart> {
  const length = rule.length
  if (length.unit !== 'from_payload') return { rule }
  const capped: ClockRule = { ...rule, length: length.ceiling }
  const stated = statedFromPayload(length, await payloadOfSeq(tx, start.startedByEventSeq))
  if (stated === null) return { rule: capped }
  const cap = computeRuleDue(capped, length.ceiling, start.onDate, start.calendar).due
  if (compareCivil(stated, cap) === 1) return { rule: capped }
  return { rule: { ...rule, length: { unit: 'stated_date' } }, statedDue: stated }
}

export interface CappedMove {
  computedDue: CivilDate
  currentDue: CivilDate
  status: 'running' | 'overdue'
}

export async function statedCap(
  tx: DbOrTx,
  rule: ClockRule,
  clock: {
    startedByEventSeq: number | null
    computedDue: string | null
    currentDue: string | null
  },
): Promise<CivilDate | null> {
  if (rule.length.unit !== 'from_payload' || clock.computedDue === null) return null
  const payload = await payloadOfSeq(tx, clock.startedByEventSeq ?? undefined)
  const stated = statedFromPayload(rule.length, payload)
  if (stated === null || clock.currentDue === null) return null
  return addDays(stated, daysBetween(clock.computedDue as CivilDate, clock.currentDue as CivilDate))
}

export function capAtStated<T extends CappedMove>(
  move: T,
  cap: CivilDate | null,
  stored: { currentDue: CivilDate; overdue: boolean; today: CivilDate },
): T {
  if (cap === null || compareCivil(move.currentDue, cap) <= 0) return move
  const capped = compareCivil(cap, stored.currentDue) < 0 ? stored.currentDue : cap
  const overdue = stored.overdue && compareCivil(capped, stored.today) < 0
  return { ...move, currentDue: capped, status: overdue ? 'overdue' : 'running' }
}
