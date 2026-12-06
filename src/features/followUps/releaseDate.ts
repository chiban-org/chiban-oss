import { and, desc, eq, ne } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { clocks, followUpFilings } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { certificateRuleKey } from '@/features/clocks/followUpKeys'
import { type CivilDate, compareCivil } from '@/types/civilDate'

export type ReleaseDateRefusal =
  | 'release_future_date'
  | 'release_before_certificate'
  | 'release_before_amendment'

const RESTRICTION_AMENDED = 'restriction_amended'

async function latestAmendmentOn(db: DbOrTx, applicationId: string): Promise<CivilDate | null> {
  const key = certificateRuleKey()
  if (key === null) return null
  const [latest] = await db
    .select({ startDate: clocks.startDate })
    .from(clocks)
    .where(
      and(
        clocksOfApplication(applicationId),
        eq(clocks.ruleKey, key),
        eq(clocks.startEvent, RESTRICTION_AMENDED),
        ne(clocks.status, 'superseded'),
      ),
    )
    .orderBy(desc(clocks.startDate))
    .limit(1)
  return (latest?.startDate ?? null) as CivilDate | null
}

export async function releaseDateRefusal(
  db: DbOrTx,
  input: { applicationId: string; releasesFilingId: string; releasedOn: CivilDate },
  today: CivilDate,
): Promise<ReleaseDateRefusal | null> {
  if (compareCivil(input.releasedOn, today) > 0) return 'release_future_date'
  const [released] = await db
    .select({ filedOn: followUpFilings.filedOn })
    .from(followUpFilings)
    .where(eq(followUpFilings.id, input.releasesFilingId))
  const certificateFiledOn = (released?.filedOn ?? null) as CivilDate | null
  if (certificateFiledOn !== null && compareCivil(input.releasedOn, certificateFiledOn) < 0) {
    return 'release_before_certificate'
  }
  const amendedOn = await latestAmendmentOn(db, input.applicationId)
  if (
    amendedOn !== null &&
    (certificateFiledOn === null || compareCivil(amendedOn, certificateFiledOn) >= 0) &&
    compareCivil(input.releasedOn, amendedOn) < 0
  ) {
    return 'release_before_amendment'
  }
  return null
}
