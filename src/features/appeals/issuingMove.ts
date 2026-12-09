import { eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { caseTransitions } from '@/db/schema'
import { type RecordedUnder, recordedTransition } from '@/features/lifecycle/versions/recordedMoves'
import { loadPack } from '@/features/packs/loadPack'

export function issuedUnderItsVersion(move: RecordedUnder & { transitionKey: string }): boolean {
  return recordedTransition(loadPack(), move)?.purpose === 'issue'
}

export async function challengesAnIssue(
  db: DbOrTx,
  targetTransitionId: string | null,
): Promise<boolean> {
  if (targetTransitionId === null) return false
  const [move] = await db
    .select()
    .from(caseTransitions)
    .where(eq(caseTransitions.id, targetTransitionId))
  return move !== undefined && issuedUnderItsVersion(move)
}
