import { and, eq, gt, inArray, lte } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { caseHolds, holdPermitActions } from '@/db/schema'
import { permitResolutionDates } from '@/features/appeals/permitAppeals'
import type { ApplicationContext } from '@/features/applications/context'
import { developmentHoldKind } from '@/features/enforcement/holdReads'
import { suspendingHoldKinds } from '@/features/lifecycle/holds/suspendingHolds'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'

async function caseHoldSpans(
  tx: Tx,
  applicationId: string,
  kinds: readonly string[],
): Promise<{ start: string; end: string | null }[]> {
  if (kinds.length === 0) return []
  return await tx
    .select({ start: caseHolds.placedOn, end: caseHolds.releasedOn })
    .from(caseHolds)
    .where(
      and(
        eq(caseHolds.caseKind, 'application'),
        eq(caseHolds.caseId, applicationId),
        inArray(caseHolds.holdKind, [...kinds]),
      ),
    )
}

export async function lastReturnToIssued(
  tx: Tx,
  app: Pick<ApplicationContext, 'id' | 'issuedOn'>,
): Promise<string | null> {
  const [holdRows, caseSpans, resolvedOn] = await Promise.all([
    tx
      .select({ start: holdPermitActions.actedOn, end: holdPermitActions.reinstatedOn })
      .from(holdPermitActions)
      .where(
        and(eq(holdPermitActions.applicationId, app.id), eq(holdPermitActions.action, 'suspended')),
      ),
    caseHoldSpans(tx, app.id, suspendingHoldKinds(loadPack())),
    permitResolutionDates(tx, app.id),
  ])
  const spans = [...holdRows, ...caseSpans]
  const heldAcross = (on: string) =>
    spans.some((h) => h.start < on && (h.end === null || h.end > on))
  const dates = [app.issuedOn, ...resolvedOn, ...spans.map((r) => r.end)]
  return (
    dates
      .filter((x): x is string => x !== null && !heldAcross(x))
      .sort()
      .at(-1) ?? null
  )
}

export async function pastHoldCovered(
  tx: Tx,
  applicationId: string,
  on: CivilDate,
): Promise<boolean> {
  const kind = developmentHoldKind()
  const ended = kind === null ? [] : await caseHoldSpans(tx, applicationId, [kind])
  if (ended.some((h) => h.end !== null && h.start <= on && h.end > on)) return true
  const [row] = await tx
    .select({ actedOn: holdPermitActions.actedOn })
    .from(holdPermitActions)
    .where(
      and(
        eq(holdPermitActions.applicationId, applicationId),
        eq(holdPermitActions.action, 'suspended'),
        lte(holdPermitActions.actedOn, on),
        gt(holdPermitActions.reinstatedOn, on),
      ),
    )
    .limit(1)
  return row !== undefined
}
