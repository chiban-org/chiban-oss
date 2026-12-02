import { eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { applications } from '@/db/schema'
import { recordedFlags } from '@/features/determinations/flags'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import { optionSnapshotOf } from '@/features/localOptions/snapshot'
import type { LocalOptionValues } from '@/features/packs/schema'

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
  const [row] = await db
    .select({ applicability: applications.applicability })
    .from(applications)
    .where(eq(applications.id, applicationId))
  const localOptions = optionSnapshotOf({
    applicability: (row?.applicability ?? null) as LocalOptionValues | null,
  })
  return { ...facts, determinations, localOptions }
}
