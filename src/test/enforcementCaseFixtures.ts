import { and, eq, getTableColumns, sql } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { caseDisclosures, enforcementCases, recordEvents } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { disclosedSql } from '@/features/disclosure/disclosedSql'
import { moveEnforcementCase, openEnforcementCase } from '@/features/enforcement/cases'
import { withdrawFinding } from '@/features/enforcement/findingChanges'
import { type FindingInput, recordFinding } from '@/features/enforcement/findings'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import type { StatePack } from '@/features/packs/schema'
import { PERMIT_FILE_SERIES } from '@/test/packs/retentionEventsPack'

const signal = new AbortController().signal

export const at = (day: string) => new Date(`${day}T16:00:00Z`)

export function withCaseClosedSeries(pack: StatePack): StatePack {
  const m = pack.manifest
  return { ...pack, manifest: { ...m, recordSeries: [...m.recordSeries, PERMIT_FILE_SERIES] } }
}

function must<T>(result: { ok: true; value: T } | { ok: false; error: unknown }, what: string): T {
  if (!result.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, `${what} failed: ${JSON.stringify(result.error)}`)
  }
  return result.value
}

export async function caseRowOf(db: Db, ref: CaseRef) {
  const [row] = await db
    .select({
      status: enforcementCases.state,
      state: enforcementCases.state,
      stateCategory: enforcementCases.stateCategory,
      lifecycleKey: enforcementCases.lifecycleKey,
      rowVersion: enforcementCases.rowVersion,
      closedOn: enforcementCases.closedOn,
      closureReason: enforcementCases.closureReason,
    })
    .from(enforcementCases)
    .where(eq(enforcementCases.id, ref.id))
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no such case')
  return row
}

export async function systemEventsOf(db: Db, ref: CaseRef) {
  return await db
    .select({ kind: recordEvents.kind, occurredOn: recordEvents.occurredOn })
    .from(recordEvents)
    .where(and(eq(recordEvents.caseId, ref.id)))
}

export async function lastMoveOf(db: Db, ref: CaseRef) {
  const moves = await caseTransitionsFor(db, ref)
  const last = moves.at(-1)
  if (last === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'the case has no move')
  return last
}

export async function openedCase(db: Db, officer: Actor, day: string): Promise<CaseRef> {
  const made = must(
    await openEnforcementCase(db, officer, { locationText: '14 Birch Lane' }, signal, at(day)),
    'open case',
  )
  return { kind: 'enforcement_case', id: made.caseId }
}

export async function investigatingCase(db: Db, officer: Actor, day: string): Promise<CaseRef> {
  const ref = await openedCase(db, officer, day)
  must(
    await moveEnforcementCase(
      db,
      officer,
      { caseId: ref.id, purpose: 'investigate', expectedRowVersion: 1 },
      signal,
      at(day),
    ),
    'investigate',
  )
  return ref
}

export function findingOn(ref: CaseRef, day: string): FindingInput {
  return {
    caseId: ref.id,
    provisionKind: 'zoning_ordinance',
    provisionRef: 'Vellmora Zoning Code 7.2',
    facts: 'A shed was built in the setback.',
    inspectionDate: day,
  }
}

export async function caseWithFinding(
  db: Db,
  officer: Actor,
  day: string,
): Promise<{ ref: CaseRef; findingId: string }> {
  const ref = await investigatingCase(db, officer, day)
  const found = must(
    await recordFinding(db, officer, findingOn(ref, day), signal, at(day)),
    'finding',
  )
  return { ref, findingId: found.findingId }
}

export async function resolvedCase(db: Db, officer: Actor, day: string): Promise<CaseRef> {
  const { ref } = await caseWithFinding(db, officer, day)
  must(
    await moveEnforcementCase(
      db,
      officer,
      { caseId: ref.id, purpose: 'resolve', expectedRowVersion: 3 },
      signal,
      at(day),
    ),
    'resolve',
  )
  return ref
}

export async function withdrawn(db: Db, officer: Actor, findingId: string, now: Date) {
  return must(
    await withdrawFinding(
      db,
      officer,
      { findingId, reason: 'Recorded on the wrong lot.' },
      signal,
      now,
    ),
    'withdraw',
  )
}

export async function markCaseDisclosed(db: Db, caseId: string, summary: string): Promise<void> {
  await db
    .update(enforcementCases)
    .set({ publicSummary: summary })
    .where(eq(enforcementCases.id, caseId))
  await db.insert(caseDisclosures).values({
    caseKind: 'enforcement_case',
    caseId,
    source: 'override',
    disclosed: true,
    ground: 'Published by staff',
    decidedOn: '2027-01-04',
  })
}

export async function casesWithDisclosure(db: Db) {
  return await db
    .select({
      ...getTableColumns(enforcementCases),
      disclosed: sql<boolean>`${disclosedSql('enforcement_case', enforcementCases.id)}`,
    })
    .from(enforcementCases)
}

export async function caseDisclosed(db: Db, caseId: string): Promise<boolean | undefined> {
  return (await casesWithDisclosure(db)).find((c) => c.id === caseId)?.disclosed
}
