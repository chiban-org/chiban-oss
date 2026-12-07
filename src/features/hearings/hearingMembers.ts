import { eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { boardDecisions } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { applicationsServedByHearing, type HearingRow } from '@/features/hearings/caseOwner'

export interface HearingMember {
  applicationId: string
  label: string
  decided: boolean
}

export async function hearingMembers(
  db: DbOrTx,
  hearing: Pick<HearingRow, 'id' | 'caseKind' | 'caseId'>,
  signal: AbortSignal,
): Promise<HearingMember[]> {
  const decided = new Set(
    (
      await db
        .select({ applicationId: boardDecisions.applicationId })
        .from(boardDecisions)
        .where(eq(boardDecisions.hearingId, hearing.id))
    ).map((d) => d.applicationId),
  )
  const members: HearingMember[] = []
  for (const applicationId of await applicationsServedByHearing(db, hearing)) {
    const app = await loadApplicationContext(db, applicationId, signal)
    const label = `${app?.typeBody.label ?? 'Application'} ${app?.number ?? ''}`.trim()
    members.push({ applicationId, label, decided: decided.has(applicationId) })
  }
  return members
}
