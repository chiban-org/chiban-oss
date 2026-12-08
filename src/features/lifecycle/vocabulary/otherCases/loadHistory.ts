import { and, desc, eq, isNull, max, or } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { applications, caseEvents, caseTransitions } from '@/db/schema'
import { type CaseRef, PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { enteredBy } from '@/features/lifecycle/entered'
import {
  type Candidate,
  DWELLING_UNITS,
  type HistoryFact,
  type SumFact,
} from '@/features/lifecycle/facts/vocabulary/history'
import { matcherFor } from '@/features/lifecycle/facts/vocabulary/historyMatch'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { type CaseRow, loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'
import { liveMove } from './loadCount'

const OPENING_EVENT = 'received'

export interface HistoryData {
  candidates: Candidate[]
}

async function latestLiveEvent(db: DbOrTx, ref: CaseRef, key: string): Promise<CivilDate | null> {
  const [row] = await db
    .select({ on: max(caseEvents.effectiveOn) })
    .from(caseEvents)
    .leftJoin(caseTransitions, eq(caseTransitions.id, caseEvents.sourceId))
    .where(
      and(
        eq(caseEvents.caseKind, ref.kind),
        eq(caseEvents.caseId, ref.id),
        eq(caseEvents.eventKey, key),
        or(isNull(caseTransitions.id), liveMove()),
      ),
    )
  return (row?.on ?? null) as CivilDate | null
}

function inInitialState(row: CaseRow): boolean {
  if (row.lifecycleKey === null || row.lifecycleVersion === null) return false
  return pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion).initial === row.state
}

async function anchorOf(
  db: DbOrTx,
  ref: CaseRef,
  row: CaseRow,
  event: string | undefined,
): Promise<CivilDate | null> {
  if (event !== undefined) return await latestLiveEvent(db, ref, event)
  const entered = await enteredBy(db, ref)
  if (entered !== null) return entered.effectiveOn
  return inInitialState(row) ? await latestLiveEvent(db, ref, OPENING_EVENT) : null
}

function numberIn(payload: unknown, key: string): number | undefined {
  if (typeof payload !== 'object' || payload === null) return undefined
  const value: unknown = new Map(Object.entries(payload as Record<string, unknown>)).get(key)
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value !== 'string' || value.trim() === '') return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

async function quantityOf(db: DbOrTx, ref: CaseRef, quantity: string): Promise<number | undefined> {
  if (quantity === DWELLING_UNITS) {
    if (ref.kind !== 'application') return undefined
    const [row] = await db
      .select({ facts: applications.facts })
      .from(applications)
      .where(eq(applications.id, ref.id))
    return numberIn(row?.facts, quantity)
  }
  const moves = await db
    .select({ payload: caseTransitions.payload })
    .from(caseTransitions)
    .where(
      and(eq(caseTransitions.caseKind, ref.kind), eq(caseTransitions.caseId, ref.id), liveMove()),
    )
    .orderBy(desc(caseTransitions.seq))
  for (const move of moves) {
    const value = numberIn(move.payload, quantity)
    if (value !== undefined) return value
  }
  return undefined
}

function othersThan(ref: CaseRef, found: readonly CaseRef[]): CaseRef[] {
  const unique = new Map(found.map((c) => [`${c.kind}:${c.id}`, c]))
  unique.delete(`${ref.kind}:${ref.id}`)
  return [...unique.values()]
}

async function candidateOf(
  db: DbOrTx,
  ref: CaseRef,
  fact: HistoryFact | SumFact,
): Promise<Candidate | null> {
  const row = await loadCaseRow(db, ref)
  if (row === null || row.state === PRE_FILING_STATE) return null
  const categories = fact.where?.inCategory
  if (categories !== undefined && !categories.includes(row.stateCategory)) return null
  const on = await anchorOf(db, ref, row, fact.where?.event)
  if (on === null) return null
  if (fact.fact === 'history') return { on }
  const quantity = await quantityOf(db, ref, fact.quantity)
  return quantity === undefined ? { on } : { on, quantity }
}

export async function loadHistory(
  db: DbOrTx,
  ref: CaseRef,
  fact: HistoryFact | SumFact,
  signal: AbortSignal,
): Promise<HistoryData> {
  const toleranceFt = fact.fact === 'history' ? (fact.toleranceFt ?? 0) : 0
  const role = fact.fact === 'history' ? (fact.role ?? null) : null
  const found = await matcherFor(fact.match)(
    db,
    { ref, kinds: fact.kinds, toleranceFt, role },
    signal,
  )
  const candidates: Candidate[] = []
  for (const other of othersThan(ref, found)) {
    const candidate = await candidateOf(db, other, fact)
    if (candidate !== null) candidates.push(candidate)
  }
  return { candidates }
}
