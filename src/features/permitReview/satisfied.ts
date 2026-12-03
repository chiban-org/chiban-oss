import type { Db } from '@/db/client'
import { transactionResult } from '@/db/transactionResult'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { lockedReviewPeriod } from '@/features/permitReview/openPeriod'
import { closePeriod, type ReviewError } from '@/features/permitReview/reviews'
import { storeConditionsSatisfiedPermit } from '@/features/permits/annotatedPermit'
import { getObjectStore, type ObjectStore } from '@/features/storage/objectStore'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export async function recordConditionsSatisfied(
  db: Db,
  actor: Actor,
  input: {
    applicationId: string
    expectedClockId: string
    requestedOn: CivilDate
    determinedOn: CivilDate
    facts: string
  },
  signal: AbortSignal,
  now: Date = new Date(),
  deps: { store?: ObjectStore } = {},
): Promise<
  Result<
    { reviewId: string; permitDocumentId: string },
    ReviewError | 'facts_required' | 'determined_before_request'
  >
> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'application.manage', signal)))
    return err('forbidden')
  const facts = input.facts.trim()
  if (facts === '') return err('facts_required')
  if (compareCivil(input.determinedOn, input.requestedOn) < 0)
    return err('determined_before_request')
  return await transactionResult(db, async (tx) => {
    const period = await lockedReviewPeriod(
      tx,
      {
        applicationId: input.applicationId,
        expectedClockId: input.expectedClockId,
        on: input.determinedOn,
      },
      signal,
      now,
    )
    if (!period.ok) return period
    const reviewId = await closePeriod(
      tx,
      period.value,
      {
        applicationId: input.applicationId,
        actor,
        on: input.determinedOn,
        row: {
          result: 'permanently_satisfied',
          requestedOn: input.requestedOn,
          satisfactionFacts: facts,
        },
      },
      'permit_review.satisfied',
      signal,
    )
    const permitDocumentId = await storeConditionsSatisfiedPermit(
      tx,
      actor,
      { applicationId: input.applicationId, store: deps.store ?? getObjectStore() },
      signal,
    )
    return ok({ reviewId, permitDocumentId })
  })
}
