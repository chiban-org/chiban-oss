import { eq } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { caseTransitions } from '@/db/schema'
import { calendarPolicy } from '@/features/clocks/townCalendar'
import { localToUtc } from '@/features/inspections/zonedTime'
import { anchoredStartDate } from '@/features/lifecycle/clockAnchor'
import type { FactContext } from '@/features/lifecycle/facts/types'
import type { CaseEventRow } from '@/features/lifecycle/store/events'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import type { ClockRule } from '@/features/packs/schema'
import { townTimeZone } from '@/features/town/timeZone'
import type { CivilDate } from '@/types/civilDate'
import { startFromDate } from './limitation'
import { payloadField } from './payloadLength'
import { type StartMomentInput, startMoment, timeOfDay } from './startMoment'

export interface ClockStart {
  startDate: CivilDate
  startAt: Date | null
}

type Payload = Readonly<Record<string, unknown>>

export async function movePayloadOf(tx: DbOrTx, transitionId: string): Promise<Payload> {
  const [row] = await tx
    .select({ payload: caseTransitions.payload })
    .from(caseTransitions)
    .where(eq(caseTransitions.id, transitionId))
  const payload = row?.payload
  return typeof payload === 'object' && payload !== null ? (payload as Payload) : {}
}

function readsMovePayload(rule: ClockRule): boolean {
  return (
    rule.startFrom !== undefined ||
    rule.startAt !== undefined ||
    rule.cutoff !== undefined ||
    rule.deliveryOffset !== undefined
  )
}

function countsFromMoment(rule: ClockRule): boolean {
  return (
    rule.startAt !== undefined || rule.cutoff !== undefined || rule.deliveryOffset !== undefined
  )
}

async function payloadOfEvent(tx: Tx, event: CaseEventRow): Promise<Payload> {
  if (event.sourceId === null || event.source === 'derived' || event.source === 'town') return {}
  return await movePayloadOf(tx, event.sourceId)
}

function methodOf(rule: ClockRule, payload: Payload): string | null {
  const field = rule.deliveryOffset?.field
  const value = field === undefined ? undefined : payloadField(payload, field)
  return typeof value === 'string' && value !== '' ? value : null
}

function startDayOf(rule: ClockRule, payload: Payload, fallback: CivilDate): CivilDate {
  if (rule.startFrom !== undefined) return startFromDate(rule.startFrom, payload) ?? fallback
  if (rule.startAt !== undefined) {
    return startFromDate({ field: rule.startAt.dateField }, payload) ?? fallback
  }
  return fallback
}

function minuteOf(rule: ClockRule, payload: Payload): number | null {
  const field = rule.startAt?.timeField
  const value = field === undefined ? undefined : payloadField(payload, field)
  return typeof value === 'string' ? timeOfDay(value) : null
}

function openingInstant(event: CaseEventRow): Date | null {
  const value = event.payload === undefined ? undefined : payloadField(event.payload, 'start_at')
  if (typeof value !== 'string') return null
  const at = new Date(value)
  return Number.isNaN(at.getTime()) ? null : at
}

export function momentInput(
  rule: ClockRule,
  payload: Payload,
  fallback: CivilDate,
  timeZone: string,
): StartMomentInput {
  const on = startDayOf(rule, payload, fallback)
  const minute = minuteOf(rule, payload)
  return {
    at: minute === null ? null : localToUtc(on, minute, timeZone),
    on,
    method: methodOf(rule, payload),
  }
}

export async function clockStartFor(
  tx: Tx,
  rule: ClockRule,
  event: CaseEventRow,
  ctx: FactContext,
  signal: AbortSignal,
): Promise<ClockStart> {
  const anchored = anchoredStartDate(rule, ctx.events, event.effectiveOn)
  if (!readsMovePayload(rule)) return { startDate: anchored, startAt: openingInstant(event) }
  const payload = await payloadOfEvent(tx, event)
  const on = startDayOf(rule, payload, anchored)
  if (!countsFromMoment(rule)) return { startDate: on, startAt: null }
  const timeZone = await townTimeZone(tx, signal)
  const calendar = await loadTownCalendar(tx, signal)
  return startMoment(
    momentInput(rule, payload, on, timeZone),
    rule,
    timeZone,
    calendarPolicy(calendar, rule.countingProfile ?? null),
    calendar.asOf(on),
  )
}
