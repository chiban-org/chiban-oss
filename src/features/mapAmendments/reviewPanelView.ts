import type { DbOrTx } from '@/db/client'
import type { RecommendationRow } from '@/db/schema'
import { formatCivilDate } from '@/lib/formatDate'
import { byLawClockOf, reviewRequestOf } from './legislativeActionChecks'
import { isDecidingResult } from './recommendationTypes'

export interface ReviewPanel {
  text: string | null
  offersRequest: boolean
  awaitingRequest: boolean
}

const REQUESTERS = {
  aggrieved_person: 'by',
  legislative_body: 'by the legislative body, through',
} as const

export async function loadReviewPanel(
  db: DbOrTx,
  applicationId: string,
  latest: RecommendationRow | null,
): Promise<ReviewPanel> {
  const window = await byLawClockOf(db, applicationId, 'commission')
  if (window === null) return { text: null, offersRequest: false, awaitingRequest: false }
  const request = await reviewRequestOf(db, applicationId)
  if (request !== null) {
    return {
      text: `Review by the legislative body was asked for ${REQUESTERS[request.requestedBy]} ${request.requesterName} on ${formatCivilDate(request.filedOn)}.`,
      offersRequest: false,
      awaitingRequest: false,
    }
  }
  const final = latest !== null && isDecidingResult(latest.result)
  const open = window.status === 'running' || window.status === 'overdue'
  return {
    text: open
      ? `The recommendation becomes final unless review by the legislative body is asked for by ${formatCivilDate(window.currentDue)}.`
      : null,
    offersRequest: final && (open || window.status === 'lapsed'),
    awaitingRequest: true,
  }
}
