import { and, eq, ne } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import {
  clocks,
  type LegislativeHearingRow,
  legislativeActions,
  legislativeHearings,
  legislativeReviewRequests,
  type RecommendationRow,
  type ReviewRequestRow,
} from '@/db/schema'
import {
  clockOperationOfLawEffects,
  recommendationFinalBody,
} from '@/features/clocks/operationOfLawRule'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import type { LegislativeActionError, LegislativeActionInput } from './overrideCheck'

export type BodyClock = typeof clocks.$inferSelect

export async function byLawClockOf(
  db: DbOrTx,
  applicationId: string,
  body: 'legislative' | 'commission',
): Promise<BodyClock | null> {
  const rows = await db
    .select()
    .from(clocks)
    .where(and(eq(clocks.applicationId, applicationId), ne(clocks.status, 'superseded')))
  return rows.find((c) => recommendationFinalBody(clockOperationOfLawEffects(c)) === body) ?? null
}

export async function hasLegislativeAction(db: DbOrTx, applicationId: string): Promise<boolean> {
  const rows = await db
    .select({ id: legislativeActions.id })
    .from(legislativeActions)
    .where(eq(legislativeActions.applicationId, applicationId))
  return rows.length > 0
}

export async function reviewRequestOf(
  db: DbOrTx,
  applicationId: string,
): Promise<ReviewRequestRow | null> {
  const [row] = await db
    .select()
    .from(legislativeReviewRequests)
    .where(eq(legislativeReviewRequests.applicationId, applicationId))
  return row ?? null
}

export async function requestCheck(
  db: DbOrTx,
  applicationId: string,
  votedOn?: CivilDate,
): Promise<Result<null, 'no_request' | 'before_request'>> {
  const reviewWindow = await byLawClockOf(db, applicationId, 'commission')
  if (reviewWindow === null) return ok(null)
  const request = await reviewRequestOf(db, applicationId)
  if (request === null) return err('no_request')
  return votedOn !== undefined && votedOn < request.filedOn ? err('before_request') : ok(null)
}

export async function deadlineCheck(
  tx: Tx,
  input: { applicationId: string; votedOn: CivilDate },
  recommendation: RecommendationRow,
): Promise<Result<{ late: boolean }, LegislativeActionError>> {
  const clock = await byLawClockOf(tx, input.applicationId, 'legislative')
  const past = clock !== null && input.votedOn > clock.currentDue
  if (!past) return ok({ late: false })
  return recommendation.result === 'none' ? ok({ late: true }) : err('after_deadline')
}

export async function ownHearingCheck(
  tx: Tx,
  input: LegislativeActionInput,
): Promise<Result<LegislativeHearingRow | null, LegislativeActionError>> {
  if (input.path !== 'own_hearing') return ok(null)
  if (input.legislativeHearingId === undefined) return err('own_hearing_missing')
  const [row] = await tx
    .select()
    .from(legislativeHearings)
    .where(
      and(
        eq(legislativeHearings.id, input.legislativeHearingId),
        eq(legislativeHearings.applicationId, input.applicationId),
      ),
    )
  const held = row?.status === 'held' && row.heldOn !== null && row.heldOn <= input.votedOn
  return held ? ok(row) : err('own_hearing_missing')
}
