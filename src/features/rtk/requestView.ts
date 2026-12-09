import { and, asc, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '@/db/client'
import { type RTK_RECEIVED_VIA, rtkRequests, rtkTimeStatements, rtkWithholdings } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { SubjectDue } from '@/features/clocks/subjectDue'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { rtkRequestVisibleTo } from '@/features/rtk/access'
import { requestCompletedOn } from '@/features/rtk/requestCompletion'
import { requestDues } from '@/features/rtk/requestDues'
import {
  type RequestStage,
  requestEnded,
  requestStageOf,
  requestStateLabel,
  requestWithdrawn,
} from '@/features/rtk/requestStage'
import { residencyDenialAllowed } from '@/features/rtk/residency'
import {
  firstResponseTimeliness,
  type RtkTimeliness,
  undatedTimeliness,
} from '@/features/rtk/timeliness'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export interface RtkRequestView {
  id: string
  number: string
  receivedOn: CivilDate
  receivedVia: (typeof RTK_RECEIVED_VIA)[number]
  requesterName: string | null
  requesterContact: string | null
  residencyCategory: string | null
  description: string
  state: string
  stateLabel: string
  stateCategory: StateCategory
  stage: RequestStage
  responseDue: SubjectDue | null
  statedDue: SubjectDue | null
  firstResponseOn: CivilDate | null
  firstResponseKind: string | null
  firstResponseUrl: string | null
  acknowledgedOn: CivilDate | null
  clarificationQuestion: string | null
  clarificationAnswer: string | null
  clarificationAnsweredOn: CivilDate | null
  withdrawalNote: string | null
  completedOn: CivilDate | null
  followUpOn: CivilDate | null
  deniedOn: CivilDate | null
  residencyDenialAllowed: boolean
  rowVersion: number
  timeliness: RtkTimeliness
  current: RtkTimeliness | null
  timeStatements: (typeof rtkTimeStatements.$inferSelect)[]
  withholdings: (typeof rtkWithholdings.$inferSelect)[]
}

export async function rtkRequestView(
  db: Db,
  actor: Actor,
  requestId: string,
  today: CivilDate,
  signal: AbortSignal,
): Promise<Result<RtkRequestView, 'not_found'>> {
  signal.throwIfAborted()
  if (!z.string().uuid().safeParse(requestId).success) return err('not_found')
  const [row] = await db
    .select()
    .from(rtkRequests)
    .where(and(eq(rtkRequests.id, requestId), rtkRequestVisibleTo(actor)))
  if (row === undefined) return err('not_found')
  const timeStatements = await db
    .select()
    .from(rtkTimeStatements)
    .where(eq(rtkTimeStatements.requestId, requestId))
    .orderBy(asc(rtkTimeStatements.statedOn))
  const withholdings = await db
    .select()
    .from(rtkWithholdings)
    .where(eq(rtkWithholdings.requestId, requestId))
    .orderBy(asc(rtkWithholdings.createdAt))
  const firstResponseOn = row.firstResponseOn as CivilDate | null
  const dues = await requestDues(db, row.id)
  const timeliness =
    dues.responseDue === null
      ? undatedTimeliness(dues.responseTargetDue, firstResponseOn)
      : firstResponseTimeliness(dues.responseDue.due, firstResponseOn, today)
  const current =
    dues.runningDue === null ? null : firstResponseTimeliness(dues.runningDue, null, today)
  const stage = requestStageOf(row, {
    withdrawn: requestEnded(row) && (await requestWithdrawn(db, row.id)),
    timeStated: dues.runningIsStated,
  })
  return ok({
    id: row.id,
    number: row.number,
    receivedOn: row.receivedOn as CivilDate,
    receivedVia: row.receivedVia,
    requesterName: row.requesterName,
    requesterContact: row.requesterContact,
    residencyCategory: row.residencyCategory,
    description: row.description,
    state: row.state,
    stateLabel: requestStateLabel(row),
    stateCategory: row.stateCategory,
    stage,
    responseDue: dues.responseDue,
    statedDue: dues.statedDue,
    firstResponseOn,
    firstResponseKind: row.firstResponseKind,
    firstResponseUrl: row.firstResponseUrl,
    acknowledgedOn: row.acknowledgedOn as CivilDate | null,
    clarificationQuestion: row.clarificationQuestion,
    clarificationAnswer: row.clarificationAnswer,
    clarificationAnsweredOn: row.clarificationAnsweredOn as CivilDate | null,
    withdrawalNote: row.withdrawalNote,
    completedOn: await requestCompletedOn(db, { id: row.id, ended: requestEnded(row) }, signal),
    followUpOn: row.followUpOn as CivilDate | null,
    deniedOn: row.deniedOn as CivilDate | null,
    residencyDenialAllowed: residencyDenialAllowed(row),
    rowVersion: row.rowVersion,
    timeliness,
    current,
    timeStatements,
    withholdings,
  })
}
