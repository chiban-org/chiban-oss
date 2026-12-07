import { and, eq, inArray, isNotNull, lt } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { appeals, applications, clocks, projectCases, townCases } from '@/db/schema'
import type { ClockRow } from '@/features/clocks/adjustClock'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import type { CaseTransitionRow } from '@/features/lifecycle/store/transitions'
import { recordedTransition } from '@/features/lifecycle/versions/recordedMoves'
import { loadPack, type Pack } from '@/features/packs/loadPack'
import { type CivilDate, compareCivil } from '@/types/civilDate'

export function packFiresLifecycleOutcomes(pack: Pack): boolean {
  return (pack.lifecycles ?? []).some((l) =>
    l.transitions.some((t) => t.operationOfLaw !== undefined),
  )
}

type PinnedKey = { key: string; version: number } | null

function pinnedOf(row: { key: string | null; version: number | null } | undefined): PinnedKey {
  return row === undefined || row.key === null || row.version === null
    ? null
    : { key: row.key, version: row.version }
}

async function pinnedKeyOf(db: DbOrTx, ref: CaseRef): Promise<PinnedKey> {
  const table =
    ref.kind === 'application'
      ? applications
      : ref.kind === 'appeal'
        ? appeals
        : ref.kind === 'project_case'
          ? projectCases
          : ref.kind === 'town_case'
            ? townCases
            : null
  if (table === null) return null
  const [row] = await db
    .select({ key: table.lifecycleKey, version: table.lifecycleVersion })
    .from(table)
    .where(eq(table.id, ref.id))
  return pinnedOf(row)
}

export async function firesPinnedLifecycleOutcome(db: DbOrTx, clock: ClockRow): Promise<boolean> {
  const pinned = await pinnedKeyOf(db, { kind: clock.caseKind, id: clock.caseId })
  if (pinned === null) return false
  return pinnedLifecycle(loadPack(), pinned.key, pinned.version).transitions.some(
    (t) => t.operationOfLaw?.clock === clock.ruleKey,
  )
}

type Candidate = { clock: ClockRow; ref: CaseRef }

const OTHER_KINDS = ['appeal', 'project_case', 'town_case'] as const

function pastDue(today: CivilDate) {
  return and(inArray(clocks.status, ['running', 'overdue']), lt(clocks.currentDue, today))
}

async function applicationCandidates(tx: Tx, today: CivilDate, only?: CaseRef) {
  if (only !== undefined && only.kind !== 'application') return []
  const rows = await tx
    .select({ clock: clocks })
    .from(clocks)
    .innerJoin(applications, eq(applications.id, clocks.caseId))
    .where(
      and(
        eq(clocks.caseKind, 'application'),
        pastDue(today),
        isNotNull(applications.lifecycleKey),
        ...(only === undefined ? [] : [eq(clocks.caseId, only.id)]),
      ),
    )
  return rows.map(
    (r): Candidate => ({ clock: r.clock, ref: { kind: 'application', id: r.clock.caseId } }),
  )
}

async function otherCandidates(tx: Tx, today: CivilDate, only?: CaseRef) {
  if (only?.kind === 'application') return []
  const rows = await tx
    .select()
    .from(clocks)
    .where(
      and(
        only === undefined
          ? inArray(clocks.caseKind, [...OTHER_KINDS])
          : and(eq(clocks.caseKind, only.kind), eq(clocks.caseId, only.id)),
        pastDue(today),
      ),
    )
  const found: Candidate[] = []
  for (const clock of rows) {
    const ref: CaseRef = { kind: clock.caseKind, id: clock.caseId }
    if ((await pinnedKeyOf(tx, ref)) !== null) found.push({ clock, ref })
  }
  return found
}

function byCreation(a: Candidate, b: Candidate): number {
  const at = a.clock.createdAt.getTime() - b.clock.createdAt.getTime()
  return at !== 0 ? at : a.clock.id < b.clock.id ? -1 : a.clock.id > b.clock.id ? 1 : 0
}

export async function lifecycleCandidates(
  tx: Tx,
  today: CivilDate,
  only?: CaseRef,
): Promise<Candidate[]> {
  return [
    ...(await applicationCandidates(tx, today, only)),
    ...(await otherCandidates(tx, today, only)),
  ].sort(byCreation)
}

function requestedOnOf(row: CaseTransitionRow): CivilDate | null {
  const on = (row.payload as Record<string, unknown>).requested_on
  return typeof on === 'string' ? (on as CivilDate) : null
}

export function certifiedRequest(
  rows: readonly CaseTransitionRow[],
  pack: Pick<Pack, 'lifecycles'>,
  clock: ClockRow,
): CivilDate | null {
  const isRequest = (row: CaseTransitionRow) => {
    const t = recordedTransition(pack, row)
    return t?.action.type === 'review_request' && t.action.clock === clock.ruleKey
  }
  const eligible = rows.filter((row) => {
    const on = requestedOnOf(row)
    return (
      row.supersededBy === null &&
      isRequest(row) &&
      on !== null &&
      compareCivil(on, clock.currentDue as CivilDate) === 1
    )
  })
  const latest = eligible.reduce<CaseTransitionRow | null>(
    (best, row) => (best === null || row.seq > best.seq ? row : best),
    null,
  )
  if (latest === null) return null
  const payload = latest.payload as Record<string, unknown>
  if (payload.status !== 'certified') return null
  const decidedOn = payload.decided_on
  return typeof decidedOn === 'string' ? (decidedOn as CivilDate) : requestedOnOf(latest)
}
