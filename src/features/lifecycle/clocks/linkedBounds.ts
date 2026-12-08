import { and, eq, inArray, isNull, or } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { caseLinks, clocks } from '@/db/schema'
import type { SystemActor } from '@/features/audit/actorRef'
import { recordAdjustment } from '@/features/clocks/adjustClock'
import { computeDue } from '@/features/clocks/computeDue'
import { calendarPolicy, type TownCalendar } from '@/features/clocks/townCalendar'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { clockRuleOf, openClocks } from '@/features/lifecycle/runner/clockPasses'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import type { Pack } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import { type CivilDate, daysBetween } from '@/types/civilDate'
import {
  type BoundKind,
  boundedDue,
  type LinkedCaseFacts,
  linkedBoundDate,
} from './linkedBoundRule'

export { boundedDue, linkedBoundDate }

const BOUND_ACTOR: SystemActor = { kind: 'system', job: 'clocks.linked_bound' }

const REASONS: Readonly<Record<BoundKind, string>> = {
  statutory_floor: 'Raised to the floor a linked case sets.',
  statutory_exception: 'Lowered to the ceiling a linked case sets.',
}

function boundLinks(pack: Pack): string[] {
  return pack.rules.flatMap((r) =>
    r.kind === 'clock' && r.bounds !== undefined
      ? [r.bounds.floor?.link, r.bounds.ceiling?.link].filter((l): l is string => l !== undefined)
      : [],
  )
}

async function linkedCases(
  tx: Tx,
  ref: CaseRef,
  links: readonly string[],
): Promise<{ link: string; ref: CaseRef }[]> {
  const rows = await tx
    .select()
    .from(caseLinks)
    .where(
      and(
        inArray(caseLinks.linkKind, [...links]),
        isNull(caseLinks.endedOn),
        or(
          and(eq(caseLinks.fromKind, ref.kind), eq(caseLinks.fromId, ref.id)),
          and(eq(caseLinks.toKind, ref.kind), eq(caseLinks.toId, ref.id)),
        ),
      ),
    )
  return rows.map((row) => {
    const from = row.fromKind === ref.kind && row.fromId === ref.id
    const other: CaseRef = from
      ? { kind: row.toKind, id: row.toId }
      : { kind: row.fromKind, id: row.fromId }
    return { link: row.linkKind, ref: other }
  })
}

async function linkedFactsOf(
  tx: Tx,
  ref: CaseRef,
  links: readonly string[],
): Promise<LinkedCaseFacts[]> {
  const facts: LinkedCaseFacts[] = []
  for (const linked of await linkedCases(tx, ref, links)) {
    const events = await caseEventsFor(tx, linked.ref)
    const rows = (await clocksForCase(tx, linked.ref)).filter((c) => c.status !== 'superseded')
    facts.push({
      link: linked.link,
      events,
      clocks: rows.map((c) => ({
        ruleKey: c.ruleKey,
        currentDue: c.currentDue as CivilDate | null,
      })),
    })
  }
  return facts
}

type Count = (start: CivilDate, days: number) => CivilDate

function counter(rule: ClockRule, profile: string | null, calendar: TownCalendar): Count {
  return (start: CivilDate, days: number): CivilDate =>
    computeDue({
      start,
      length: { unit: 'days', value: days },
      direction: 'after',
      clockType: rule.clockType,
      holidays: calendar.asOf(start),
      policy: calendarPolicy(calendar, profile),
    }).due
}

async function lockedClock(tx: Tx, id: string) {
  const [row] = await tx.select().from(clocks).where(eq(clocks.id, id)).for('update')
  return row
}

function nextDue(
  rule: ClockRule,
  current: CivilDate,
  linked: readonly LinkedCaseFacts[],
  count: Count,
) {
  const floor = rule.bounds?.floor
  const ceiling = rule.bounds?.ceiling
  return boundedDue(
    current,
    floor === undefined ? null : linkedBoundDate(floor, linked, count, 'latest'),
    ceiling === undefined ? null : linkedBoundDate(ceiling, linked, count, 'earliest'),
  )
}

async function boundOne(
  tx: Tx,
  bounded: { clockId: string; rule: ClockRule; count: Count },
  linked: readonly LinkedCaseFacts[],
  signal: AbortSignal,
): Promise<boolean> {
  const row = await lockedClock(tx, bounded.clockId)
  if (row?.currentDue == null || (row.status !== 'running' && row.status !== 'overdue')) {
    return false
  }
  const current = row.currentDue as CivilDate
  const next = nextDue(bounded.rule, current, linked, bounded.count)
  if (next.kind === null) return false
  await recordAdjustment(
    tx,
    BOUND_ACTOR,
    row,
    {
      kind: next.kind,
      days: daysBetween(current, next.due),
      newDue: next.due,
      reason: REASONS[next.kind],
    },
    signal,
  )
  if (row.status === 'overdue' && next.kind === 'statutory_exception') {
    await tx.update(clocks).set({ status: 'overdue' }).where(eq(clocks.id, row.id))
  }
  return true
}

async function boundClocksOf(
  tx: Tx,
  scope: { ref: CaseRef; pack: Pack; links: readonly string[]; calendar: TownCalendar },
  signal: AbortSignal,
): Promise<boolean> {
  const bounded = (await openClocks(tx, scope.ref)).flatMap((clock) => {
    const rule = clockRuleOf(scope.pack, clock)
    if (rule?.bounds === undefined) return []
    return [
      { clockId: clock.id, rule, count: counter(rule, clock.countingProfile, scope.calendar) },
    ]
  })
  if (bounded.length === 0) return false
  const linked = await linkedFactsOf(tx, scope.ref, scope.links)
  let moved = false
  for (const one of bounded) moved = (await boundOne(tx, one, linked, signal)) || moved
  return moved
}

const MAX_BOUND_VISITS_PER_CASE = 8

const keyOf = (ref: CaseRef) => `${ref.kind}:${ref.id}`

export async function applyLinkedBounds(
  tx: Tx,
  ref: CaseRef,
  pack: Pack,
  signal: AbortSignal,
): Promise<void> {
  const links = [...new Set(boundLinks(pack))]
  if (links.length === 0) return
  const calendar = await loadTownCalendar(tx, signal)
  const queue: CaseRef[] = []
  const enqueue = (targets: readonly CaseRef[]) => {
    for (const t of targets) if (!queue.some((q) => keyOf(q) === keyOf(t))) queue.push(t)
  }
  enqueue([ref, ...(await linkedCases(tx, ref, links)).map((l) => l.ref)])
  const visits = new Map<string, number>()
  for (let target = queue.shift(); target !== undefined; target = queue.shift()) {
    const visited = visits.get(keyOf(target)) ?? 0
    if (visited >= MAX_BOUND_VISITS_PER_CASE) continue
    visits.set(keyOf(target), visited + 1)
    if (await boundClocksOf(tx, { ref: target, pack, links, calendar }, signal)) {
      enqueue((await linkedCases(tx, target, links)).map((l) => l.ref))
    }
  }
}
