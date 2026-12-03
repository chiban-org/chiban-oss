import type { DbOrTx } from '@/db/client'
import { formatCivilDate } from '@/lib/formatDate'
import { byLawClockOf, reviewRequestOf } from './legislativeActionChecks'
import { latestRecommendation } from './recommendationRows'

export interface TransmittalWords {
  recommendationLine: string
  legislativeLine: string
}

const WITH_RECOMMENDATION =
  'The recommendation and the record of the proceeding are transmitted with this letter.'
const WITHOUT_RECOMMENDATION =
  'The commission forwards this case without a recommendation. The record of the proceeding is transmitted with this letter.'

async function legislativeLineOf(db: DbOrTx, applicationId: string): Promise<string> {
  const finalAction = await byLawClockOf(db, applicationId, 'legislative')
  const finalActionLine =
    finalAction === null
      ? ''
      : `The legislative body must take final action by ${formatCivilDate(finalAction.currentDue)}.`
  const request = await reviewRequestOf(db, applicationId)
  if (request !== null) {
    const asked = `Review by the legislative body was asked for on ${formatCivilDate(request.filedOn)}.`
    return finalActionLine === '' ? asked : `${asked} ${finalActionLine}`
  }
  const reviewWindow = await byLawClockOf(db, applicationId, 'commission')
  if (reviewWindow === null) return finalActionLine
  const open = reviewWindow.status === 'running' || reviewWindow.status === 'overdue'
  const due = formatCivilDate(reviewWindow.currentDue)
  return open
    ? `The recommendation becomes final unless review by the legislative body is asked for by ${due}.`
    : `The recommendation became final because review by the legislative body was not asked for by ${due}.`
}

export async function transmittalWordsOf(
  db: DbOrTx,
  applicationId: string,
): Promise<TransmittalWords> {
  const latest = await latestRecommendation(db, applicationId)
  if (latest === null) return { recommendationLine: '', legislativeLine: '' }
  return {
    recommendationLine: latest.result === 'none' ? WITHOUT_RECOMMENDATION : WITH_RECOMMENDATION,
    legislativeLine: await legislativeLineOf(db, applicationId),
  }
}
