import { and, asc, eq, inArray, isNotNull, lt } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { applications, clocks } from '@/db/schema'
import type { ClockRow } from '@/features/clocks/adjustClock'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CaseTransitionRow } from '@/features/lifecycle/store/transitions'
import type { Pack } from '@/features/packs/loadPack'
import type { Lifecycle } from '@/features/packs/schema/lifecycle'
import { type CivilDate, compareCivil } from '@/types/civilDate'

export function packFiresLifecycleOutcomes(pack: Pack): boolean {
  return (pack.lifecycles ?? []).some((l) =>
    l.transitions.some((t) => t.operationOfLaw !== undefined),
  )
}

export async function lifecycleCandidates(
  tx: Tx,
  today: CivilDate,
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
  lifecycle: Lifecycle,
  clock: ClockRow,
): CivilDate | null {
  const requestKeys = new Set(
    lifecycle.transitions
      .filter((t) => t.action.type === 'review_request' && t.action.clock === clock.ruleKey)
      .map((t) => t.key),
  )
  const eligible = rows.filter((row) => {
    const on = requestedOnOf(row)
    return (
      row.supersededBy === null &&
      requestKeys.has(row.transitionKey) &&
      on !== null &&
      compareCivil(on, clock.currentDue as CivilDate) === 1
    )
  })
  const latest = eligible.reduce<CaseTransitionRow | null>(
    (best, row) => (best === null || row.seq > best.seq ? row : best),
    null,
  )
  if (latest === null) return null
  const status = (latest.payload as Record<string, unknown>).status
  return status === 'certified' ? requestedOnOf(latest) : null
}
