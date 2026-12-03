import { asc, desc, eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { applicationConditions, boardDecisions } from '@/db/schema'
import { conditionsInForce } from '@/features/mapAmendments/legislativeOutcomes'

async function boardDecisionConditions(db: DbOrTx, applicationId: string): Promise<string[]> {
  const [latest] = await db
    .select({ conditions: boardDecisions.conditions })
    .from(boardDecisions)
    .where(eq(boardDecisions.applicationId, applicationId))
    .orderBy(desc(boardDecisions.votedOn), desc(boardDecisions.recordedAt))
    .limit(1)
  return (latest?.conditions ?? []).map((c) => c.text)
}

async function applicationConditionTexts(db: DbOrTx, applicationId: string): Promise<string[]> {
  const rows = await db
    .select({ text: applicationConditions.textSnapshot })
    .from(applicationConditions)
    .where(eq(applicationConditions.applicationId, applicationId))
    .orderBy(asc(applicationConditions.code))
  return rows.map((r) => r.text)
}

export async function restrictionConditions(db: DbOrTx, applicationId: string): Promise<string[]> {
  const inForce = await conditionsInForce(db, applicationId)
  if (inForce.length > 0) return inForce.map((c) => c.text)
  const decided = await boardDecisionConditions(db, applicationId)
  if (decided.length > 0) return decided
  return await applicationConditionTexts(db, applicationId)
}
