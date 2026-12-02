import type { DbOrTx } from '@/db/client'
import { recordedFlags } from '@/features/determinations/flags'
import type { ProjectFacts } from '@/features/forms/validateSubmission'

export async function factsWithDeterminations(
  db: DbOrTx,
  applicationId: string,
  facts: ProjectFacts,
): Promise<ProjectFacts> {
  const recorded = await recordedFlags(db, applicationId)
  const determinations = Object.fromEntries(
    Object.entries(recorded).flatMap(([key, satisfied]) =>
      satisfied === null ? [] : [[key, satisfied] as const],
    ),
  )
  return { ...facts, determinations }
}
