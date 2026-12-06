import { and, desc, eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { clocks, decisionNotices } from '@/db/schema'
import type { ApplicationContext } from '@/features/applications/context'
import { type ShownOutcome, shownOutcomeOf } from '@/features/applications/firedOutcomes'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { operationOfLawEffects } from '@/features/clocks/operationOfLawRule'
import { effectiveBindings } from '@/features/config/bindings'
import { noticeClockKeys } from '@/features/lifecycle/readers/byLawClocks'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'

export interface DecisionNoticeView {
  required: boolean
  dueOn: CivilDate | null
  mailedOn: CivilDate | null
  refusedOn: CivilDate | null
  finalOn: CivilDate | null
  citation: string | null
}

async function mailedOnOf(db: Db, applicationId: string): Promise<CivilDate | null> {
  const [notice] = await db
    .select({ mailedOn: decisionNotices.mailedOn })
    .from(decisionNotices)
    .where(eq(decisionNotices.applicationId, applicationId))
  return (notice?.mailedOn as CivilDate | undefined) ?? null
}

function refusedOn(shown: ShownOutcome | null): CivilDate | null {
  return shown?.result === 'refused' ? shown.firedOn : null
}

function finalOn(shown: ShownOutcome | null): CivilDate | null {
  if (shown?.result !== 'recommendation_final') return null
  return shown.legalEffectiveOn ?? shown.firedOn
}

export async function loadDecisionNotice(
  db: Db,
  app: ApplicationContext,
): Promise<DecisionNoticeView | null> {
  const pack = loadPack()
  const bound = new Set(effectiveBindings(app.typeBody, pack))
  const pinned = app.lifecycleKey !== null ? new Set(noticeClockKeys(pack)) : new Set<string>()
  const rule = pack.rules.find(
    (r) =>
      bound.has(r.key) &&
      (pinned.has(r.key) || operationOfLawEffects(r)?.metByDecisionNotice === true),
  )
  const shown = await shownOutcomeOf(db, app.id)
  if (rule === undefined) {
    if (shown === null) return null
    return {
      required: false,
      dueOn: shown.dueOn,
      mailedOn: null,
      refusedOn: refusedOn(shown),
      finalOn: finalOn(shown),
      citation: shown.citation,
    }
  }
  const [clock] = await db
    .select({ currentDue: clocks.currentDue })
    .from(clocks)
    .where(and(clocksOfApplication(app.id), eq(clocks.ruleKey, rule.key)))
    .orderBy(desc(clocks.createdAt))
    .limit(1)
  return {
    required: true,
    dueOn: (clock?.currentDue as CivilDate | undefined) ?? null,
    mailedOn: await mailedOnOf(db, app.id),
    refusedOn: refusedOn(shown),
    finalOn: finalOn(shown),
    citation: rule.citation.label,
  }
}
