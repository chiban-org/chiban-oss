import { and, eq, isNull } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx, Tx } from '@/db/client'
import { operationOfLawOutcomes } from '@/db/schema'
import { operationOfLawEffects } from '@/features/clocks/operationOfLawRule'
import { shownRunnerOutcome } from '@/features/lifecycle/readers/shownRunnerOutcome'
import { loadPack } from '@/features/packs/loadPack'
import type { OperationOfLawResult, OperationOfLawTrigger } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

export interface FiredOutcome {
  applicationId: string
  ruleKey: string
  ruleVersion: number
  trigger: OperationOfLawTrigger
  result: OperationOfLawResult
  dueOn: CivilDate
  firedOn: CivilDate
  legalEffectiveOn?: CivilDate
}

export type FiredOutcomeRow = typeof operationOfLawOutcomes.$inferSelect

export async function recordFiredOutcome(tx: Tx, outcome: FiredOutcome): Promise<void> {
  const [existing] = await tx
    .select({ id: operationOfLawOutcomes.applicationId })
    .from(operationOfLawOutcomes)
    .where(eq(operationOfLawOutcomes.applicationId, outcome.applicationId))
  if (existing !== undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'the application already has a fired outcome', {
      applicationId: outcome.applicationId,
    })
  }
  await tx.insert(operationOfLawOutcomes).values(outcome)
}

export type ShownResult = OperationOfLawResult | 'recommendation_final'

export interface ShownOutcome {
  result: ShownResult
  firedOn: CivilDate
  dueOn: CivilDate
  legalEffectiveOn: CivilDate | null
  citation: string
}

export async function liveFiredOutcome(
  db: DbOrTx,
  applicationId: string,
): Promise<FiredOutcomeRow | null> {
  const [row] = await db
    .select()
    .from(operationOfLawOutcomes)
    .where(
      and(
        eq(operationOfLawOutcomes.applicationId, applicationId),
        isNull(operationOfLawOutcomes.supersededAt),
      ),
    )
  return row ?? null
}

export async function shownOutcomeOf(
  db: DbOrTx,
  applicationId: string,
): Promise<ShownOutcome | null> {
  const runner = await shownRunnerOutcome(db, applicationId)
  if (runner !== undefined) return runner
  const row = await liveFiredOutcome(db, applicationId)
  if (row === null) return null
  const rule = loadPack().rules.find((r) => r.key === row.ruleKey && r.version === row.ruleVersion)
  if (rule === undefined || !operationOfLawEffects(rule)?.showsOutcomeAndAppeal) return null
  return {
    result: row.result,
    firedOn: row.firedOn as CivilDate,
    dueOn: row.dueOn as CivilDate,
    legalEffectiveOn: (row.legalEffectiveOn as CivilDate | null) ?? null,
    citation: rule.citation.label,
  }
}
