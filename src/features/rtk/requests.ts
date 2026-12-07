import { and, asc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db, Tx } from '@/db/client'
import {
  RTK_RECEIVED_VIA,
  type RtkStatus,
  rtkRequests,
  rtkTimeStatements,
  rtkWithholdings,
} from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { nextNumber } from '@/features/applications/createApplication'
import { type AuditActor, writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { computeSubjectDue, type SubjectDue } from '@/features/clocks/subjectDue'
import { withStatus } from '@/features/lifecycle/kinds/legacyCategories'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { activePack } from '@/features/packs/registry'
import { packRoles } from '@/features/packs/roles'
import { civilDateSchema } from '@/features/packs/schema'
import { recordSystemEvent } from '@/features/records/recordEvents'
import { rtkRequestVisibleTo } from '@/features/rtk/access'
import { rtkDueContext } from '@/features/rtk/dueContext'
import { requestCompletedOn } from '@/features/rtk/requestCompletion'
import {
  residencyCategoryIssue,
  residencyDenialAllowed,
  residencyStatementRequired,
  residencyToStore,
} from '@/features/rtk/residency'
import { firstResponseTimeliness, type RtkTimeliness } from '@/features/rtk/timeliness'
import { townToday } from '@/features/town/today'
import { type CivilDate, civilYear, daysBetween } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

const LogSchema = z.object({
  receivedOn: civilDateSchema,
  receivedVia: z.enum(RTK_RECEIVED_VIA),
  requesterName: z.string().trim().max(200).optional(),
  requesterContact: z.string().trim().max(300).optional(),
  description: z.string().trim().min(1).max(5000),
  residencyCategory: z.string().trim().min(1).max(100).optional(),
})

export function responseRule() {
  const rule = ruleByKey(loadPack(), packRoles().rules.rtkResponse)
  if (rule.kind !== 'clock')
    throw new AppError(ErrorIds.RTK_INVARIANT, 'The records response rule is not a clock', {
      key: rule.key,
    })
  return rule
}

export async function logRequest(
  db: Db,
  actor: Actor,
  input: z.input<typeof LogSchema>,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<
  Result<
    { requestId: string; number: string; due: CivilDate },
    'forbidden' | 'invalid' | 'future_date' | 'unknown_residency'
  >
> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'rtk.manage', signal)
  if (!allowed.ok) return err('forbidden')
  const parsed = LogSchema.safeParse(input)
  if (!parsed.success) return err('invalid')
  const value = parsed.data
  if (residencyCategoryIssue(value.residencyCategory, false) !== null)
    return err('unknown_residency')
  return await transactionResult(db, async (tx) => {
    await lockClosuresShared(tx)
    const today = await townToday(tx, now, signal)
    if (daysBetween(today, value.receivedOn) > 0) return err('future_date')
    const statementRequired = await residencyStatementRequired(tx, signal)
    return ok(
      await insertRequest(
        tx,
        { ...value, residencyStatementRequired: statementRequired, createdBy: actor.userId },
        { kind: 'user', userId: actor.userId },
        signal,
      ),
    )
  })
}

export interface NewRequest {
  receivedOn: CivilDate
  receivedVia: (typeof RTK_RECEIVED_VIA)[number]
  requesterName?: string | undefined
  requesterContact?: string | undefined
  description: string
  residencyCategory?: string | undefined
  residencyStatementRequired: boolean
  createdBy: string | null
}

export async function insertRequest(
  tx: Tx,
  value: NewRequest,
  auditActor: AuditActor,
  signal: AbortSignal,
): Promise<{ requestId: string; number: string; due: CivilDate }> {
  const due = computeSubjectDue(responseRule(), value.receivedOn, await rtkDueContext(tx, signal))
  const number = await nextNumber(
    tx,
    activePack().labels.recordsRequestPrefix,
    civilYear(value.receivedOn),
  )
  const [row] = await tx
    .insert(rtkRequests)
    .values({
      number,
      receivedOn: value.receivedOn,
      receivedVia: value.receivedVia,
      requesterName: value.requesterName ?? null,
      requesterContact: value.requesterContact ?? null,
      description: value.description,
      residencyCategory: residencyToStore(value.residencyCategory),
      residencyStatementRequired: value.residencyStatementRequired,
      responseDue: due,
      openDueOn: due.due,
      createdBy: value.createdBy,
      ...withStatus('records_request', 'open'),
    })
    .returning({ id: rtkRequests.id })
  const requestId = row?.id ?? ''
  await writeAudit(
    tx,
    {
      actor: auditActor,
      action: 'rtk.request_logged',
      entityType: 'rtk_request',
      entityId: requestId,
      after: { number, receivedOn: value.receivedOn, due: due.due },
    },
    signal,
  )
  return { requestId, number, due: due.due }
}

export interface RtkRequestView {
  id: string
  number: string
  receivedOn: CivilDate
  receivedVia: (typeof RTK_RECEIVED_VIA)[number]
  requesterName: string | null
  requesterContact: string | null
  residencyCategory: string | null
  description: string
  status: RtkStatus
  responseDue: SubjectDue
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
  const timeliness = firstResponseTimeliness(row.responseDue.due, firstResponseOn, today)
  const current =
    row.openDueOn === null || row.status === 'closed' || row.status === 'withdrawn'
      ? null
      : firstResponseTimeliness(row.openDueOn as CivilDate, null, today)
  return ok({
    id: row.id,
    number: row.number,
    receivedOn: row.receivedOn as CivilDate,
    receivedVia: row.receivedVia,
    requesterName: row.requesterName,
    requesterContact: row.requesterContact,
    residencyCategory: row.residencyCategory,
    description: row.description,
    status: row.status,
    responseDue: row.responseDue,
    statedDue: row.statedDue,
    firstResponseOn,
    firstResponseKind: row.firstResponseKind,
    firstResponseUrl: row.firstResponseUrl,
    acknowledgedOn: row.acknowledgedOn as CivilDate | null,
    clarificationQuestion: row.clarificationQuestion,
    clarificationAnswer: row.clarificationAnswer,
    clarificationAnsweredOn: row.clarificationAnsweredOn as CivilDate | null,
    withdrawalNote: row.withdrawalNote,
    completedOn: await requestCompletedOn(db, row, signal),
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

function noteOf(note: string | undefined): string | null {
  const trimmed = note?.trim() ?? ''
  return trimmed === '' ? null : trimmed
}

export async function closeRequest(
  db: Db,
  actor: Actor,
  input: {
    requestId: string
    to: 'closed' | 'withdrawn'
    expectedRowVersion: number
    withdrawalNote?: string
  },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, 'forbidden' | 'not_found' | 'stale_version' | 'already_closed'>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'rtk.manage', signal)
  if (!allowed.ok) return err('forbidden')
  return await transactionResult(db, async (tx) => {
    const [row] = await tx
      .select()
      .from(rtkRequests)
      .where(eq(rtkRequests.id, input.requestId))
      .for('update')
    if (row === undefined) return err('not_found')
    if (row.rowVersion !== input.expectedRowVersion) return err('stale_version')
    if (row.status === 'closed' || row.status === 'withdrawn') return err('already_closed')
    const note = input.to === 'withdrawn' ? noteOf(input.withdrawalNote) : null
    const today = await townToday(tx, now, signal)
    await tx
      .update(rtkRequests)
      .set({
        ...withStatus('records_request', input.to),
        openDueOn: null,
        withdrawalNote: note,
        rowVersion: row.rowVersion + 1,
      })
      .where(eq(rtkRequests.id, row.id))
    await recordSystemEvent(tx, { kind: 'request_completed', rtkRequestId: row.id }, today)
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: `rtk.request_${input.to}`,
        entityType: 'rtk_request',
        entityId: row.id,
        before: { status: row.status },
        after: { status: input.to, on: today, ...(note === null ? {} : { withdrawalNote: note }) },
      },
      signal,
    )
    return ok(undefined)
  })
}
