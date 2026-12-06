import { asc, eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { clockAdjustments, clocks } from '@/db/schema'
import {
  consentDocumentChoices,
  type DocumentChoice,
  waiverNeedsWrittenConsent,
} from '@/features/clocks/consentDocuments'
import { type ClockExplanation, explainClock } from '@/features/clocks/explainClock'
import { consequenceText } from '@/features/lifecycle/readers/consequenceText'
import { noRecommendationConsequence } from '@/features/mapAmendments/noRecommendation'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'

export type ClockView = ClockExplanation & {
  clockId: string
  consentDocuments: DocumentChoice[] | null
}

export async function clockExplanations(
  db: Db,
  applicationId: string,
  today: CivilDate,
): Promise<ClockView[]> {
  const pack = loadPack()
  const rows = await db
    .select()
    .from(clocks)
    .where(eq(clocks.applicationId, applicationId))
    .orderBy(asc(clocks.createdAt))
  const out: ClockView[] = []
  let consent: DocumentChoice[] | null = null
  for (const clock of rows) {
    const rule = ruleByKey(pack, clock.ruleKey, clock.ruleVersion)
    if (rule.kind !== 'clock') continue
    const adjustments = await db
      .select()
      .from(clockAdjustments)
      .where(eq(clockAdjustments.clockId, clock.id))
      .orderBy(asc(clockAdjustments.createdAt))
    if (waiverNeedsWrittenConsent(rule)) {
      consent ??= await consentDocumentChoices(db, applicationId)
    }
    const explained = explainClock(clock, adjustments, rule, today)
    const declared =
      rule.consequence.kind === 'lifecycle_outcome'
        ? await consequenceText(db, {
            caseKind: 'application',
            caseId: applicationId,
            ruleKey: clock.ruleKey,
          })
        : null
    const noRecommendation = await noRecommendationConsequence(db, { ...clock, applicationId })
    out.push({
      ...explained,
      consequence: declared ?? noRecommendation ?? explained.consequence,
      clockId: clock.id,
      consentDocuments: waiverNeedsWrittenConsent(rule) ? consent : null,
    })
  }
  return out
}
