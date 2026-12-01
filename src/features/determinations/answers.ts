import { and, asc, eq } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { determinationAnswers } from '@/db/schema'
import { answerSatisfies } from '@/features/determinations/declared'
import type { Determination } from '@/features/packs/schema'

export type DeterminationAnswerRow = typeof determinationAnswers.$inferSelect

export async function answerFor(
  db: DbOrTx,
  applicationId: string,
  key: string,
): Promise<DeterminationAnswerRow | null> {
  const [row] = await db
    .select()
    .from(determinationAnswers)
    .where(
      and(
        eq(determinationAnswers.applicationId, applicationId),
        eq(determinationAnswers.determinationKey, key),
      ),
    )
  return row ?? null
}

export async function answersFor(
  db: DbOrTx,
  applicationId: string,
): Promise<DeterminationAnswerRow[]> {
  return await db
    .select()
    .from(determinationAnswers)
    .where(eq(determinationAnswers.applicationId, applicationId))
    .orderBy(asc(determinationAnswers.determinationKey))
}

export async function saveAnswer(
  tx: Tx,
  row: typeof determinationAnswers.$inferInsert,
): Promise<void> {
  const columns = {
    answer: row.answer,
    reference: row.reference ?? null,
    suggested: row.suggested ?? null,
    reason: row.reason ?? null,
    supplierKey: row.supplierKey ?? null,
    determinedOn: row.determinedOn,
    determinedBy: row.determinedBy,
  }
  await tx
    .insert(determinationAnswers)
    .values({
      applicationId: row.applicationId,
      determinationKey: row.determinationKey,
      ...columns,
    })
    .onConflictDoUpdate({
      target: [determinationAnswers.applicationId, determinationAnswers.determinationKey],
      set: columns,
    })
}

export async function answerOf(
  db: DbOrTx,
  applicationId: string,
  determination: Determination | null,
): Promise<DeterminationAnswerRow | null> {
  return determination === null ? null : await answerFor(db, applicationId, determination.key)
}

export async function satisfactionOf(
  db: DbOrTx,
  applicationId: string,
  determination: Determination | null,
): Promise<boolean | null> {
  const row = await answerOf(db, applicationId, determination)
  return determination === null || row === null ? null : answerSatisfies(determination, row.answer)
}
