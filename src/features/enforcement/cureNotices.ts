import { randomUUID } from 'node:crypto'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db, DbOrTx, Tx } from '@/db/client'
import { cureNotices, enforcementCases, violationFindings } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import type { SubjectDue } from '@/features/clocks/subjectDue'
import { subjectDueOfClock } from '@/features/clocks/subjectDueOfClock'
import {
  type CureMoveError,
  cureMoveBlock,
  recordCureMove,
} from '@/features/enforcement/cureCaseMove'
import { attachCureLetters, type CureNoticeRecipient } from '@/features/enforcement/cureNoticePdf'
import {
  casePlanCure,
  cureClockOf,
  cureRecipientRoles,
  cureRuleByKey,
  withClockDues,
} from '@/features/enforcement/cureRules'
import { cureStanding } from '@/features/enforcement/cureStanding'
import {
  instanceDuesFor,
  startInstanceClock,
} from '@/features/lifecycle/vocabulary/clockStarts/instanceClocks'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import type { CureNoticeRule } from '@/features/packs/schema'
import type { ObjectStore } from '@/features/storage/objectStore'
import { townToday } from '@/features/town/today'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

interface Recipient {
  name: string
  mailingAddress: string
}

export { applyCureProcedure } from '@/features/enforcement/cureProcedure'

async function startCureClocks(
  tx: Tx,
  input: { caseId: string; rule: CureNoticeRule; sentOn: CivilDate; ids: readonly string[] },
  signal: AbortSignal,
): Promise<SubjectDue> {
  const clockRule = cureClockOf(input.rule)
  const owner = { kind: 'enforcement_case' as const, id: input.caseId }
  const started: SubjectDue[] = []
  for (const instanceKey of input.ids) {
    const clock = await startInstanceClock(
      tx,
      { owner, rule: clockRule, onDate: input.sentOn, instanceKey },
      signal,
    )
    if (clock !== undefined) started.push(subjectDueOfClock(clock, clockRule))
  }
  const [first] = started
  if (first === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'A cure notice started no cure clock', {
      caseId: input.caseId,
    })
  }
  return first
}

export async function sendCureNotice(
  db: Db,
  store: ObjectStore,
  actor: Actor,
  input: {
    caseId: string
    findingIds: string[]
    owner: Recipient
    occupant: Recipient | 'none'
    sentOn: CivilDate
  },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<
  Result<
    { ids: string[] },
    | 'forbidden'
    | 'not_found'
    | 'no_cure_procedure'
    | 'no_open_findings'
    | 'finding_not_open'
    | 'future_date'
    | CureMoveError
  >
> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'enforcement.manage', signal)
  if (!allowed.ok) return err('forbidden')
  const findingIds = [...new Set(input.findingIds)]
  const today = await townToday(db, now, signal)
  return await transactionResult(db, async (tx) => {
    await lockClosuresShared(tx)
    const [caseRow] = await tx
      .select()
      .from(enforcementCases)
      .where(eq(enforcementCases.id, input.caseId))
      .for('update')
    if (caseRow === undefined) return err('not_found')
    const rule = cureRuleByKey(caseRow.cureRuleKey)
    if (rule === null) return err('no_cure_procedure')
    if (findingIds.length === 0) return err('no_open_findings')
    if (compareCivil(input.sentOn, today) > 0) return err('future_date')
    const open = await tx
      .select()
      .from(violationFindings)
      .where(
        and(
          inArray(violationFindings.id, findingIds),
          eq(violationFindings.caseId, input.caseId),
          eq(violationFindings.status, 'open'),
        ),
      )
    if (open.length !== findingIds.length) return err('finding_not_open')
    const move = { purpose: 'send_cure_notice' as const, on: input.sentOn }
    const blocked = await cureMoveBlock(tx, caseRow, move, { now, signal })
    if (blocked !== null) return err(blocked)
    const recipients: CureNoticeRecipient[] = []
    for (const role of cureRecipientRoles(rule, input.occupant !== 'none')) {
      if (role === 'owner') recipients.push({ role, ...input.owner })
      else if (input.occupant !== 'none') recipients.push({ role, ...input.occupant })
    }
    const ids = recipients.map(() => randomUUID())
    const cureDue = await startCureClocks(
      tx,
      { caseId: input.caseId, rule, sentOn: input.sentOn, ids },
      signal,
    )
    const documentIds = await attachCureLetters(
      tx,
      { store, actor, signal },
      {
        caseId: input.caseId,
        caseNumber: caseRow.number,
        locationText: caseRow.locationText,
        findings: open,
        rule,
        sentOn: input.sentOn,
        cureDue,
        recipients,
      },
    )
    const moved = await recordCureMove(
      tx,
      actor,
      { ...move, caseId: input.caseId, payload: { document_id: documentIds.at(0) } },
      { now, signal },
    )
    if (!moved.ok) return err(moved.error)
    const rows = await tx
      .insert(cureNotices)
      .values(
        recipients.map((r, i) => ({
          id: ids.at(i),
          caseId: input.caseId,
          findingIds,
          recipientRole: r.role,
          recipientName: r.name,
          mailingAddress: r.mailingAddress,
          sentOn: input.sentOn,
          documentId: documentIds.at(i) ?? null,
          cureDue,
          sentBy: actor.userId,
          caseTransitionId: moved.value,
        })),
      )
      .returning({ id: cureNotices.id })
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.cure_notice_sent',
        entityType: 'enforcement_case',
        entityId: input.caseId,
        after: {
          ruleKey: rule.key,
          findingIds,
          recipients: recipients.map((r) => r.role),
          sentOn: input.sentOn,
          due: cureDue.due,
        },
      },
      signal,
    )
    return ok({ ids: rows.map((r) => r.id) })
  })
}

export async function recordCureReturnReceipt(
  db: Db,
  actor: Actor,
  input: { cureNoticeId: string; receivedOn: CivilDate },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, 'forbidden' | 'not_found' | 'before_sent' | 'future_date'>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'enforcement.manage', signal)
  if (!allowed.ok) return err('forbidden')
  const today = await townToday(db, now, signal)
  return await transactionResult(db, async (tx) => {
    const [before] = await tx
      .select()
      .from(cureNotices)
      .where(eq(cureNotices.id, input.cureNoticeId))
      .for('update')
    if (before === undefined) return err('not_found')
    if (compareCivil(input.receivedOn, before.sentOn as CivilDate) < 0) return err('before_sent')
    if (compareCivil(input.receivedOn, today) > 0) return err('future_date')
    await tx
      .update(cureNotices)
      .set({ returnReceiptOn: input.receivedOn })
      .where(eq(cureNotices.id, input.cureNoticeId))
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.cure_receipt_recorded',
        entityType: 'cure_notice',
        entityId: input.cureNoticeId,
        before: { returnReceiptOn: before.returnReceiptOn },
        after: { returnReceiptOn: input.receivedOn },
      },
      signal,
    )
    return ok(undefined)
  })
}

export async function cureStatus(
  db: DbOrTx,
  caseId: string,
  today: CivilDate,
  signal: AbortSignal,
): Promise<{ rule: CureNoticeRule | null; due: CivilDate | null; lapsedUncorrected: boolean }> {
  signal.throwIfAborted()
  const [caseRow] = await db.select().from(enforcementCases).where(eq(enforcementCases.id, caseId))
  const rule = cureRuleByKey(caseRow?.cureRuleKey ?? null)
  if (rule === null) return { rule: null, due: null, lapsedUncorrected: false }
  const [notices, findings] = await Promise.all([
    db
      .select()
      .from(cureNotices)
      .where(eq(cureNotices.caseId, caseId))
      .orderBy(asc(cureNotices.sentOn)),
    db.select().from(violationFindings).where(eq(violationFindings.caseId, caseId)),
  ])
  const dues = await instanceDuesFor(db, 'enforcement_case', [caseId])
  const facts = casePlanCure(rule.key, withClockDues(notices, dues))?.notices ?? []
  return { rule, ...cureStanding(findings, facts, today) }
}
