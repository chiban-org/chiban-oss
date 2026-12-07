import { and, eq, inArray } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { applications, boardDecisions, clocks } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { classificationOfApplication } from '@/features/decisions/hearingOptional'
import { recordingIsRequired } from '@/features/decisions/recordingRequired'
import type { CivilDate } from '@/types/civilDate'

const OPEN_OR_LAPSED = ['running', 'overdue', 'lapsed'] as const

export async function lockedDecision(tx: Tx, decisionId: string) {
  const [found] = await tx
    .select({ applicationId: boardDecisions.applicationId })
    .from(boardDecisions)
    .where(eq(boardDecisions.id, decisionId))
  if (found === undefined) return null
  await tx
    .select({ id: applications.id })
    .from(applications)
    .where(eq(applications.id, found.applicationId))
    .for('update')
  const [decision] = await tx
    .select()
    .from(boardDecisions)
    .where(eq(boardDecisions.id, decisionId))
    .for('update')
  return decision ?? null
}

export async function recordingRequiredFor(
  tx: Tx,
  applicationId: string,
  signal: AbortSignal,
): Promise<boolean> {
  const app = await loadApplicationContext(tx, applicationId, signal)
  return app !== null && recordingIsRequired(classificationOfApplication(app))
}

export async function meetVoidClock(tx: Tx, clockId: string, recordedOn: CivilDate): Promise<void> {
  await tx
    .update(clocks)
    .set({ status: 'met', metOn: recordedOn })
    .where(and(eq(clocks.id, clockId), inArray(clocks.status, [...OPEN_OR_LAPSED])))
}
