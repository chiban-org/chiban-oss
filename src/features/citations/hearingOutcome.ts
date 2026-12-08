import { eq } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import {
  boardMeetings,
  type CitationHearingRow,
  type CitationRow,
  citationFinalOrders,
  citationHearings,
  citations,
  type FinalOrderRow,
} from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { moveCitation } from '@/features/citations/citationCase'
import { recordCitationFine } from '@/features/citations/citationFines'
import { citationClocks, citationRuleAt } from '@/features/citations/citationRule'
import { citationStageOf } from '@/features/citations/citationStage'
import { storeFinalOrderDocument } from '@/features/citations/finalOrders'
import { lockCitationThenHearing } from '@/features/citations/hearingLock'
import { meetingStarted, noticeStale } from '@/features/citations/hearingMeeting'
import { maximumFineCents, payableFineCents } from '@/features/citations/issueChecks'
import { computeSubjectDue } from '@/features/clocks/subjectDue'
import { townClock } from '@/features/hearings/publicMeetings'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { loadPack } from '@/features/packs/loadPack'
import type { ObjectStore } from '@/features/storage/objectStore'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type HearingResult =
  | { appeared: false }
  | {
      appeared: true
      outcome: 'dismissed'
      findings: string
      orderIssuedOn: CivilDate
      continuanceDeclined?: boolean
    }
  | {
      appeared: true
      outcome: 'upheld'
      continuanceDeclined?: boolean
      findings: string
      orderIssuedOn: CivilDate
      fineCents: number | null
      remedy: { text: string; dueOn: CivilDate; fineIfNotRemediedCents: number | null } | null
    }

export type RecordHearingError =
  | 'forbidden'
  | 'not_found'
  | 'not_scheduled'
  | 'meeting_cancelled'
  | 'meeting_not_reached'
  | 'notice_missing'
  | 'notice_late'
  | 'notice_stale'
  | 'findings_required'
  | 'nothing_ordered'
  | 'fine_over_maximum'
  | 'order_before_hearing'
  | 'remedy_due_before_order'
  | 'not_awaiting_hearing'

type OrderValues = typeof citationFinalOrders.$inferInsert

const ORDER_OUTCOMES: Readonly<Record<OrderValues['kind'], string>> = {
  hearing_upheld: 'upheld',
  hearing_dismissed: 'dismissed',
  default_no_appearance: 'no_appearance',
  default_no_response: 'no_appearance',
}

function noticeDefect(
  hearing: CitationHearingRow,
  meeting: { startsAtMinute: number; location: string },
): 'notice_missing' | 'notice_stale' | 'notice_late' | null {
  if (hearing.noticeSentOn === null) return 'notice_missing'
  if (noticeStale(hearing, meeting)) return 'notice_stale'
  return hearing.noticeSentOn > hearing.noticeDue.due ? 'notice_late' : null
}

function absentOrder(citation: CitationRow, meetingDate: CivilDate): OrderValues {
  return {
    citationId: citation.id,
    kind: 'default_no_appearance',
    enteredOn: meetingDate,
    fineCents: payableFineCents(citation),
    appealWaived: true,
    appealDue: null,
  }
}

function upheldProblem(
  citation: CitationRow,
  result: Extract<HearingResult, { outcome: 'upheld' }>,
): RecordHearingError | null {
  const fine = result.fineCents ?? 0
  if (fine <= 0 && result.remedy === null) return 'nothing_ordered'
  const max = maximumFineCents(citation)
  if (fine + (result.remedy?.fineIfNotRemediedCents ?? 0) > max) return 'fine_over_maximum'
  if (result.remedy !== null && result.remedy.dueOn < result.orderIssuedOn) {
    return 'remedy_due_before_order'
  }
  return null
}

async function heardOrder(
  tx: Tx,
  citation: CitationRow,
  result: Exclude<HearingResult, { appeared: false }>,
  meetingDate: CivilDate,
  signal: AbortSignal,
): Promise<OrderValues | RecordHearingError> {
  if (result.findings.trim() === '') return 'findings_required'
  if (result.orderIssuedOn < meetingDate) return 'order_before_hearing'
  if (result.outcome === 'upheld') {
    const problem = upheldProblem(citation, result)
    if (problem !== null) return problem
  }
  const pack = loadPack()
  const { appeal } = citationClocks(pack, citationRuleAt(citation.ruleKey, citation.ruleVersion))
  const appealDue = computeSubjectDue(
    appeal,
    result.orderIssuedOn,
    { calendar: await loadTownCalendar(tx, signal), packVersion: pack.version },
    { officeClosureRelief: false },
  )
  const base = {
    citationId: citation.id,
    enteredOn: result.orderIssuedOn,
    findings: result.findings.trim(),
    appealWaived: false,
    appealDue,
  }
  if (result.outcome === 'dismissed') return { ...base, kind: 'hearing_dismissed' }
  const fine = result.fineCents ?? 0
  return {
    ...base,
    kind: 'hearing_upheld',
    fineCents: fine > 0 ? fine : null,
    remedyText: result.remedy?.text.trim() ?? null,
    remedyDueOn: result.remedy?.dueOn ?? null,
    fineIfNotRemediedCents: result.remedy?.fineIfNotRemediedCents ?? null,
  }
}

async function enterOrder(
  tx: Tx,
  store: ObjectStore,
  actor: Actor,
  input: {
    hearing: CitationHearingRow
    citation: CitationRow
    values: OrderValues
    appeared: boolean
    now: Date
  },
  signal: AbortSignal,
): Promise<FinalOrderRow | null> {
  const moved = await moveCitation(
    tx,
    actor,
    {
      citationId: input.citation.id,
      purpose: 'enter_order',
      outcome: ORDER_OUTCOMES[input.values.kind],
      effectiveOn: input.values.enteredOn as CivilDate,
    },
    { signal, now: input.now },
  )
  const [order] = await tx
    .insert(citationFinalOrders)
    .values({
      ...input.values,
      hearingId: input.hearing.id,
      enteredBy: actor.userId,
      caseTransitionId: moved.transitionId,
    })
    .returning()
  if (order === undefined) return null
  if (order.fineCents !== null && order.fineCents > 0) {
    await recordCitationFine(
      tx,
      actor,
      {
        citation: input.citation,
        amountCents: order.fineCents,
        imposedOn: order.enteredOn as CivilDate,
      },
      signal,
    )
  }
  await storeFinalOrderDocument(tx, store, actor, { citation: input.citation, order }, signal)
  await tx
    .update(citationHearings)
    .set({ status: 'held', appeared: input.appeared })
    .where(eq(citationHearings.id, input.hearing.id))
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'enforcement.citation_final_order',
      entityType: 'citation',
      entityId: input.citation.id,
      after: { finalOrderId: order.id, kind: order.kind, enteredOn: order.enteredOn },
    },
    signal,
  )
  return order
}

export async function recordCitationHearing(
  db: Db,
  store: ObjectStore,
  actor: Actor,
  input: { hearingId: string; result: HearingResult },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ finalOrderId: string }, RecordHearingError>> {
  signal.throwIfAborted()
  if (!(await requireCapability(db, actor.userId, 'enforcement.manage', signal)).ok) {
    return err('forbidden')
  }
  return await transactionResult(db, async (tx: Tx) => {
    await lockClosuresShared(tx)
    const locked = await lockCitationThenHearing(tx, input.hearingId)
    if (locked === null) return err('not_found')
    const { hearing, citation } = locked
    if ((await citationStageOf(tx, citation)) !== 'awaiting_hearing') {
      return err('not_awaiting_hearing')
    }
    if (hearing.status !== 'scheduled') return err('not_scheduled')
    const [meeting] = await tx
      .select()
      .from(boardMeetings)
      .where(eq(boardMeetings.id, hearing.meetingId))
    if (meeting === undefined) return err('not_found')
    if (meeting.status === 'cancelled') return err('meeting_cancelled')
    const meetingDate = meeting.meetingDate as CivilDate
    if (!meetingStarted(meeting, await townClock(tx, now, signal))) {
      return err('meeting_not_reached')
    }
    const defect = noticeDefect(hearing, meeting)
    const waived = input.result.appeared && input.result.continuanceDeclined === true
    if (defect !== null && !waived) return err(defect)
    const values = input.result.appeared
      ? await heardOrder(tx, citation, input.result, meetingDate, signal)
      : absentOrder(citation, meetingDate)
    if (typeof values === 'string') return err(values)
    const order = await enterOrder(
      tx,
      store,
      actor,
      { hearing, citation, values, appeared: input.result.appeared, now },
      signal,
    )
    return order === null ? err('not_found') : ok({ finalOrderId: order.id })
  })
}
