import { and, desc, inArray } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { clocks } from '@/db/schema'
import { type ApplicationStage, isUnderReview } from '@/features/applications/applicationStage'
import { boardKindOf } from '@/features/applications/applicationTypeSchema'
import { completenessStepFor } from '@/features/applications/completenessStep'
import type { ApplicationContext } from '@/features/applications/context'
import { requireDue } from '@/features/clocks/clockDue'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { isDecisionDeadline } from '@/features/portal/decisionDeadline'
import { townToday } from '@/features/town/today'
import { caseIssuesDirectly } from '@/features/workflow/directIssue'
import { type CivilDate, compareCivil } from '@/types/civilDate'

export interface PortalRecordFacts {
  projectTitle: string
  rowVersion: number
  substep: string | null
  board: boolean
  allowsDirectIssue: boolean
  completeness: boolean
  receivedDate: CivilDate | null
  completedDate: CivilDate | null
  issuedOn: CivilDate | null
  hasInspections: boolean
  mayEnd: boolean
  withdrawable: boolean
}

export function recordFacts(
  app: ApplicationContext,
  projectTitle: string,
  ending: { mayEnd: boolean; withdrawable: boolean },
): PortalRecordFacts {
  return {
    projectTitle,
    rowVersion: app.rowVersion,
    substep: app.substep,
    board: boardKindOf(app.typeBody.classification) !== null,
    allowsDirectIssue: caseIssuesDirectly(app),
    completeness: completenessStepFor(app.typeBody.classification) !== null,
    receivedDate: app.receivedDate,
    completedDate: app.completedDate,
    issuedOn: app.issuedOn,
    hasInspections: app.typeBody.checklistKeys.length > 0,
    ...ending,
  }
}

export async function decisionDue(
  db: Db,
  applicationId: string,
  stage: ApplicationStage,
  signal: AbortSignal,
): Promise<{ date: CivilDate; late: boolean } | null> {
  if (!isUnderReview(stage)) return null
  const open = await db
    .select()
    .from(clocks)
    .where(and(clocksOfApplication(applicationId), inArray(clocks.status, ['running', 'overdue'])))
    .orderBy(desc(clocks.createdAt))
  const clock = open.find(isDecisionDeadline)
  if (clock === undefined) return null
  const date = requireDue(clock)
  const today = await townToday(db, new Date(), signal)
  return { date, late: compareCivil(today, date) > 0 }
}
