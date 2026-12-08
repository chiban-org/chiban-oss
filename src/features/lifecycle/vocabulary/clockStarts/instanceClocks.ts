import { and, eq, inArray, isNotNull, ne } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import type { ClockRow } from '@/features/clocks/adjustClock'
import { createClock } from '@/features/clocks/createClock'
import type { SubjectDue } from '@/features/clocks/subjectDue'
import { subjectDueOfClock } from '@/features/clocks/subjectDueOfClock'
import type { CaseKind, CaseRef } from '@/features/lifecycle/caseRef'
import { pauseStartedClock } from '@/features/lifecycle/holds/caseHolds'
import { reportClockChange, reportClockStart } from '@/features/lifecycle/runner/clockChange'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

const NO_FACTS = { classification: null, dwellingUnits: null, afterTheFact: false }
const OPEN = ['running', 'overdue'] as const

export interface InstanceStart {
  owner: CaseRef
  rule: ClockRule
  onDate: CivilDate
  instanceKey: string
  statedDue?: CivilDate
  startedByEventSeq?: number
}

async function rowOf(tx: DbOrTx, id: string): Promise<ClockRow | undefined> {
  const [row] = await tx.select().from(clocks).where(eq(clocks.id, id))
  return row
}

export async function liveInstanceClock(
  tx: DbOrTx,
  owner: CaseRef,
  ruleKey: string,
  instanceKey: string,
): Promise<ClockRow | undefined> {
  const [row] = await tx
    .select()
    .from(clocks)
    .where(
      and(
        eq(clocks.caseKind, owner.kind),
        eq(clocks.caseId, owner.id),
        eq(clocks.ruleKey, ruleKey),
        eq(clocks.instanceKey, instanceKey),
        ne(clocks.status, 'superseded'),
      ),
    )
  return row
}

export async function startInstanceClock(
  tx: Tx,
  start: InstanceStart,
  signal: AbortSignal,
): Promise<ClockRow | undefined> {
  const id = await createClock(
    tx,
    {
      owner: start.owner,
      rule: start.rule,
      facts: NO_FACTS,
      event: start.rule.startEvent,
      onDate: start.onDate,
      pack: loadPack(),
      startedByEventSeq: start.startedByEventSeq,
      statedDue: start.statedDue,
      instanceKey: start.instanceKey,
    },
    signal,
  )
  const created = await rowOf(tx, id)
  await reportClockStart(tx, created, start.onDate, signal)
  await pauseStartedClock(tx, start.owner, {
    id,
    ruleKey: start.rule.key,
    startDate: start.onDate,
  })
  return await rowOf(tx, id)
}

export async function restartInstanceClock(
  tx: Tx,
  start: InstanceStart,
  signal: AbortSignal,
): Promise<ClockRow | undefined> {
  const live = await liveInstanceClock(tx, start.owner, start.rule.key, start.instanceKey)
  if (live !== undefined) {
    await tx
      .update(clocks)
      .set({ status: 'superseded', supersededReason: 'restarted' })
      .where(eq(clocks.id, live.id))
    await reportClockChange(tx, { clock: live, to: 'superseded', on: start.onDate }, signal)
  }
  return await startInstanceClock(tx, start, signal)
}

export async function meetInstanceClock(
  tx: Tx,
  key: { owner: CaseRef; ruleKey: string; instanceKey: string },
  on: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  const live = await liveInstanceClock(tx, key.owner, key.ruleKey, key.instanceKey)
  if (live === undefined || !(OPEN as readonly string[]).includes(live.status)) return
  await tx.update(clocks).set({ status: 'met', metOn: on }).where(eq(clocks.id, live.id))
  await reportClockChange(tx, { clock: live, to: 'met', on }, signal)
}

function dueOf(clock: ClockRow): SubjectDue | null {
  if (clock.currentDue === null) return null
  const rule = ruleByKey(loadPack(), clock.ruleKey, clock.ruleVersion)
  return rule.kind === 'clock' ? subjectDueOfClock(clock, rule) : null
}

export async function instanceDuesFor(
  db: DbOrTx,
  kind: CaseKind,
  caseIds: readonly string[],
): Promise<Map<string, SubjectDue>> {
  const dues = new Map<string, SubjectDue>()
  if (caseIds.length === 0) return dues
  const rows = await db
    .select()
    .from(clocks)
    .where(
      and(
        eq(clocks.caseKind, kind),
        inArray(clocks.caseId, [...caseIds]),
        isNotNull(clocks.instanceKey),
        ne(clocks.status, 'superseded'),
      ),
    )
    .orderBy(clocks.createdAt)
  for (const row of rows) {
    const due = dueOf(row)
    if (row.instanceKey !== null && due !== null) dues.set(row.instanceKey, due)
  }
  return dues
}
