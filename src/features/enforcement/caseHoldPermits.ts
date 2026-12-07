import { and, asc, eq, isNull } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import { caseHolds, holdPermitActions } from '@/db/schema'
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

async function developmentCaseHoldOn(tx: Tx, applicationId: string, holdId: string) {
  const [row] = await tx
    .select({ id: caseHolds.id })
    .from(caseHolds)
    .where(
      and(
        eq(caseHolds.caseKind, 'application'),
        eq(caseHolds.caseId, applicationId),
        eq(caseHolds.sourceKind, 'development_hold'),
        eq(caseHolds.sourceId, holdId),
        isNull(caseHolds.releasedOn),
      ),
    )
  return row
}

export async function releaseDevelopmentCaseHolds(
  tx: Tx,
  actor: Actor,
  release: { holdId: string; releasedOn: CivilDate },
  signal: AbortSignal,
): Promise<void> {
  const { holdId, releasedOn } = release
  const suspended = await tx
    .select({ applicationId: holdPermitActions.applicationId })
    .from(holdPermitActions)
    .where(
      and(
        eq(holdPermitActions.holdId, holdId),
        eq(holdPermitActions.action, 'suspended'),
        isNull(holdPermitActions.reinstatedOn),
      ),
    )
    .orderBy(asc(holdPermitActions.applicationId))
  for (const { applicationId } of suspended) {
    await lockCaseRow(tx, permitRef(applicationId))
    await tx
      .update(holdPermitActions)
      .set({ reinstatedOn: releasedOn })
      .where(
        and(
          eq(holdPermitActions.holdId, holdId),
          eq(holdPermitActions.applicationId, applicationId),
        ),
      )
    const held = await developmentCaseHoldOn(tx, applicationId, holdId)
    if (held === undefined) continue
    const released = await releaseHold(
      tx,
      { holdId: held.id, releasedOn, byTransitionId: null, source: `development_hold:${holdId}` },
      actor,
      signal,
    )
    if (!released.ok) {
      throw new AppError(ErrorIds.ENF_INVARIANT, 'A held permit did not reinstate', {
        applicationId,
      })
    }
  }
}

export async function caseAppealResolvedAfter(
  tx: Tx,
  holdId: string,
  releasedOn: CivilDate,
): Promise<boolean> {
  const acted = await tx
    .select({ applicationId: holdPermitActions.applicationId, actedOn: holdPermitActions.actedOn })
    .from(holdPermitActions)
    .where(
      and(
        eq(holdPermitActions.holdId, holdId),
        eq(holdPermitActions.action, 'suspended'),
        isNull(holdPermitActions.reinstatedOn),
      ),
    )
  for (const { applicationId, actedOn } of acted) {
    const lines = await permitAppealLines(tx, applicationId)
    const later = lines.some(
      (l) => l.resolvedOn !== null && l.resolvedOn >= actedOn && l.resolvedOn > releasedOn,
    )
    if (later) return true
  }
  return false
}
