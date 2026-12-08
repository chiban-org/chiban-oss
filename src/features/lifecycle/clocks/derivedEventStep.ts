import { eq, inArray } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { boardMeetings, boards, caseEvents } from '@/db/schema'
import { refreshDisclosure } from '@/features/disclosure/refresh'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { FactEvent } from '@/features/lifecycle/facts/types'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { isTerminalCategory } from '@/features/lifecycle/runner/categories'
import { runClockPasses } from '@/features/lifecycle/runner/clockStepCore'
import { type CaseRow, loadCaseRow, lockCaseRow } from '@/features/lifecycle/store/caseRow'
import {
  appendCaseEvents,
  type CaseEventRow,
  caseEventsFor,
} from '@/features/lifecycle/store/events'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { loadPack, type Pack } from '@/features/packs/loadPack'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { type DerivedInputs, type DerivedMeeting, derivedEventDate } from './derivedEvents'
import { derivedDeclarations, derivedTerms, termEvent } from './derivedIssues'

type Context = Omit<DerivedInputs, 'events'>

interface DueEvent {
  key: string
  date: CivilDate
}

function noonOf(day: CivilDate): Date {
  return new Date(`${day}T12:00:00Z`)
}

async function meetingsOf(tx: DbOrTx, kinds: readonly string[]): Promise<DerivedMeeting[]> {
  if (kinds.length === 0) return []
  const rows = await tx
    .select({
      date: boardMeetings.meetingDate,
      kind: boardMeetings.kind,
      status: boardMeetings.status,
      boardKind: boards.kind,
    })
    .from(boardMeetings)
    .innerJoin(boards, eq(boards.id, boardMeetings.boardId))
    .where(inArray(boards.kind, [...kinds]))
  return rows.map((r) => ({ ...r, date: r.date as CivilDate }))
}

async function contextOf(tx: DbOrTx, pack: Pack, signal: AbortSignal): Promise<Context> {
  const kinds = derivedDeclarations(pack).flatMap((d) =>
    derivedTerms(d.derived).flatMap((t) =>
      'nextRegularMeeting' in t ? [t.nextRegularMeeting.boardKind] : [],
    ),
  )
  const calendar = await loadTownCalendar(tx, signal)
  return {
    meetings: await meetingsOf(tx, [...new Set(kinds)]),
    counting: calendar.policy,
    holidays: calendar.current,
  }
}

function dueEvents(
  pack: Pack,
  events: readonly FactEvent[],
  context: Context,
  today: CivilDate,
): DueEvent[] {
  return derivedDeclarations(pack).flatMap(({ key, derived }) => {
    const last = Math.max(0, ...events.filter((e) => e.key === key).map((e) => e.seq))
    const after = events.filter((e) => e.seq > last)
    const date = derivedEventDate(derived, { ...context, events: after }, today)
    return date === null ? [] : [{ key, date }]
  })
}

function derivingRow(
  row: CaseRow | null,
): row is CaseRow & { lifecycleKey: string; lifecycleVersion: number } {
  return (
    row !== null &&
    row.lifecycleKey !== null &&
    row.lifecycleVersion !== null &&
    !isTerminalCategory(row.stateCategory)
  )
}

export async function emitDerivedEvents(
  tx: Tx,
  ref: CaseRef,
  today: CivilDate,
  signal: AbortSignal,
): Promise<CaseEventRow[]> {
  const pack = loadPack()
  const declared = derivedDeclarations(pack)
  if (declared.length === 0) return []
  const row = await loadCaseRow(tx, ref)
  if (!derivingRow(row)) return []
  const lifecycle = pinnedLifecycle(pack, row.lifecycleKey, row.lifecycleVersion)
  const context = await contextOf(tx, pack, signal)
  const appended: CaseEventRow[] = []
  for (let round = 0; round <= declared.length; round += 1) {
    const due = dueEvents(pack, await caseEventsFor(tx, ref), context, today)
    if (due.length === 0) break
    const rows = await appendCaseEvents(
      tx,
      ref,
      due.map((d) => ({ key: d.key, effectiveOn: d.date, source: 'derived', sourceId: null })),
      new Date(),
    )
    const input = { ref, lifecycle, emitted: rows, entered: null, decisionFacts: {} }
    await runClockPasses(tx, { ...input, now: noonOf(today) }, signal)
    const { afterCaseEvents } = await import('@/features/lifecycle/runner/afterEvents')
    await afterCaseEvents(tx, ref, rows, null, signal, noonOf(today))
    appended.push(...rows)
  }
  return appended
}

export async function catchUpDerivedEvents(
  tx: Tx,
  ref: CaseRef,
  now: Date,
  signal: AbortSignal,
): Promise<void> {
  if (derivedDeclarations(loadPack()).length === 0) return
  await emitDerivedEvents(tx, ref, await townToday(tx, now, signal), signal)
}

export async function derivedSweepCases(tx: Tx, today: CivilDate): Promise<CaseRef[]> {
  const pack = loadPack()
  const declared = derivedDeclarations(pack)
  if (declared.length === 0) return []
  const keys = [...new Set(declared.flatMap((d) => derivedTerms(d.derived).map(termEvent)))]
  const candidates = await tx
    .selectDistinct({ kind: caseEvents.caseKind, id: caseEvents.caseId })
    .from(caseEvents)
    .where(inArray(caseEvents.eventKey, keys))
  const context = await contextOf(tx, pack, new AbortController().signal)
  const due: CaseRef[] = []
  for (const ref of candidates) {
    if (!derivingRow(await loadCaseRow(tx, ref))) continue
    if (dueEvents(pack, await caseEventsFor(tx, ref), context, today).length > 0) due.push(ref)
  }
  return due
}

export async function sweepDerivedEvents(
  tx: Tx,
  ref: CaseRef,
  today: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  await lockCaseRow(tx, ref)
  const appended = await emitDerivedEvents(tx, ref, today, signal)
  if (appended.length > 0) await refreshDisclosure(tx, ref, noonOf(today), signal)
}
