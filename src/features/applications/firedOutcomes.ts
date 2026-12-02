import { eq } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { operationOfLawOutcomes } from '@/db/schema'
import { operationOfLawEffects } from '@/features/clocks/operationOfLawRule'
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
}

export async function recordFiredOutcome(tx: Tx, outcome: FiredOutcome): Promise<void> {
  await tx.insert(operationOfLawOutcomes).values(outcome)
}

export interface ShownOutcome {
  result: OperationOfLawResult
  firedOn: CivilDate
  dueOn: CivilDate
  citation: string
}

export async function shownOutcomeOf(
  db: DbOrTx,
  applicationId: string,
): Promise<ShownOutcome | null> {
  const [row] = await db
    .select()
    .from(operationOfLawOutcomes)
    .where(eq(operationOfLawOutcomes.applicationId, applicationId))
  if (row === undefined) return null
  const rule = loadPack().rules.find((r) => r.key === row.ruleKey && r.version === row.ruleVersion)
  if (rule === undefined || !operationOfLawEffects(rule)?.showsOutcomeAndAppeal) return null
  return {
    result: row.result,
    firedOn: row.firedOn as CivilDate,
    dueOn: row.dueOn as CivilDate,
    citation: rule.citation.label,
  }
}
