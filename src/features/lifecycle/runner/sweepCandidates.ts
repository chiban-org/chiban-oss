import { and, asc, eq, inArray, isNotNull, lt } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { applications, clocks } from '@/db/schema'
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

export async function firesPinnedLifecycleOutcome(db: DbOrTx, clock: ClockRow): Promise<boolean> {
  const [app] = await db
    .select({ key: applications.lifecycleKey, version: applications.lifecycleVersion })
    .from(applications)
    .where(eq(applications.id, clock.caseId))
  if (app === undefined || app.key === null || app.version === null) return false
  return pinnedLifecycle(loadPack(), app.key, app.version).transitions.some(
    (t) => t.operationOfLaw?.clock === clock.ruleKey,
  )
}

export async function lifecycleCandidates(
  tx: Tx,
  today: CivilDate,
  only?: CaseRef,
): Promise<{ clock: ClockRow; ref: CaseRef }[]> {
  const rows = await tx
    .select({ clock: clocks })
    .from(clocks)
    .innerJoin(applications, eq(applications.id, clocks.caseId))
    .where(
      and(
        eq(clocks.caseKind, 'application'),
        inArray(clocks.status, ['running', 'overdue']),
        lt(clocks.currentDue, today),
        isNotNull(applications.lifecycleKey),
        ...(only === undefined ? [] : [eq(clocks.caseId, only.id)]),
      ),
    )
    .orderBy(asc(clocks.createdAt), asc(clocks.id))
  return rows.map((r) => ({
    clock: r.clock,
    ref: { kind: 'application', id: r.clock.caseId },
  }))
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
