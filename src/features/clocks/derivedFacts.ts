import type { DbOrTx } from '@/db/client'
import { satisfactionOf } from '@/features/determinations/answers'
import { regionalImpactDetermination } from '@/features/determinations/declared'
import type { ProjectFacts } from '@/features/forms/validateSubmission'

export async function factsWithDeterminations(
  db: DbOrTx,
  applicationId: string,
  facts: ProjectFacts,
): Promise<ProjectFacts> {
  const satisfied = await satisfactionOf(db, applicationId, regionalImpactDetermination())
  return { ...facts, regionalImpact: satisfied === true }
}
