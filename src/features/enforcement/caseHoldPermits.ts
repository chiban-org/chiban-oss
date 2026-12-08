import { and, asc, eq, isNull, ne, or } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx, Tx } from '@/db/client'
import { applications, caseHolds } from '@/db/schema'
import { permitAppealLines } from '@/features/appeals/permitAppeals'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { placeHold, releaseHold } from '@/features/lifecycle/holds/caseHolds'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

const permitRef = (id: string): CaseRef => ({ kind: 'application', id })

export async function placeDevelopmentCaseHold(
  tx: Tx,
  actor: Actor,
  input: { holdKind: string; holdId: string; applicationId: string; actedOn: CivilDate },
  signal: AbortSignal,
): Promise<Result<void, 'not_issued'>> {
  const placed = await placeHold(
    tx,
    {
      case: permitRef(input.applicationId),
      holdKind: input.holdKind,
      source: { kind: 'development_hold', id: input.holdId },
      placedOn: input.actedOn,
      byTransitionId: null,
      actor,
    },
    signal,
  )
  return placed.ok ? ok(undefined) : err('not_issued')
}

function fromDevelopmentHold(holdId: string) {
  return and(
    eq(caseHolds.caseKind, 'application'),
    eq(caseHolds.sourceKind, 'development_hold'),
    eq(caseHolds.sourceId, holdId),
  )
}

export async function openDevelopmentCaseHolds(
  db: DbOrTx,
  holdId: string,
): Promise<{ id: string; applicationId: string; placedOn: CivilDate }[]> {
  const rows = await db
    .select({ id: caseHolds.id, applicationId: caseHolds.caseId, placedOn: caseHolds.placedOn })
    .from(caseHolds)
    .where(and(fromDevelopmentHold(holdId), isNull(caseHolds.releasedOn)))
    .orderBy(asc(caseHolds.caseId))
  return rows.map((r) => ({ ...r, placedOn: r.placedOn as CivilDate }))
}

export async function developmentCaseHoldOn(
  tx: Tx,
  applicationId: string,
  holdId: string,
): Promise<{ placedOn: CivilDate } | null> {
  const [row] = await tx
    .select({ placedOn: caseHolds.placedOn })
    .from(caseHolds)
    .where(
      and(
        fromDevelopmentHold(holdId),
        eq(caseHolds.caseId, applicationId),
        isNull(caseHolds.releasedOn),
      ),
    )
  return row === undefined ? null : { placedOn: row.placedOn as CivilDate }
}

export async function suspendedUnderHold(
  tx: Tx,
  holdId: string,
): Promise<{ applicationId: string; placedOn: CivilDate }[]> {
  const rows = await tx
    .select({ applicationId: caseHolds.caseId, placedOn: caseHolds.placedOn })
    .from(caseHolds)
    .innerJoin(applications, eq(applications.id, caseHolds.caseId))
    .where(
      and(
        fromDevelopmentHold(holdId),
        or(
          isNull(caseHolds.releasedOn),
          and(
            eq(caseHolds.releaseSource, 'terminal'),
            or(
              isNull(applications.closureReason),
              ne(applications.closureReason, 'revoked_under_hold'),
            ),
          ),
        ),
      ),
    )
    .orderBy(asc(caseHolds.caseId))
  return rows.map((r) => ({ ...r, placedOn: r.placedOn as CivilDate }))
}

export async function releaseDevelopmentCaseHolds(
  tx: Tx,
  actor: Actor,
  release: { holdId: string; releasedOn: CivilDate },
  signal: AbortSignal,
): Promise<void> {
  const { holdId, releasedOn } = release
  for (const held of await openDevelopmentCaseHolds(tx, holdId)) {
    await lockCaseRow(tx, permitRef(held.applicationId))
    if ((await developmentCaseHoldOn(tx, held.applicationId, holdId)) === null) continue
    const released = await releaseHold(
      tx,
      { holdId: held.id, releasedOn, byTransitionId: null, source: `development_hold:${holdId}` },
      actor,
      signal,
    )
    if (!released.ok) {
      throw new AppError(ErrorIds.ENF_INVARIANT, 'A held permit did not reinstate', {
        applicationId: held.applicationId,
      })
    }
  }
}

export async function caseAppealResolvedAfter(
  tx: Tx,
  holdId: string,
  releasedOn: CivilDate,
): Promise<boolean> {
  for (const { applicationId, placedOn } of await suspendedUnderHold(tx, holdId)) {
    const lines = await permitAppealLines(tx, applicationId)
    const later = lines.some(
      (l) => l.resolvedOn !== null && l.resolvedOn >= placedOn && l.resolvedOn > releasedOn,
    )
    if (later) return true
  }
  return false
}
