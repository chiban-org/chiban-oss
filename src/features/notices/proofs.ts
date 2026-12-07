import { and, eq, inArray, notInArray, sql } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import {
  documents,
  hearings,
  noticeItems,
  noticeProofSupersessions,
  noticeProofs,
  noticeSets,
} from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { syncTransmittalClock, TRANSMITTAL_SUBJECT } from '@/features/decisions/regionalTransmittal'
import { isPrintedLetter } from '@/features/documents/evidence'
import { isEvidenceKind } from '@/features/documents/types'
import { applicationsServedBy, applicationsServedByHearing } from '@/features/hearings/caseOwner'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { channelLabel, type NoticeChannel } from '@/features/notices/channels'
import { methodAllowed, type ProofMethod, referenceRequired } from '@/features/notices/proofMethods'
import { RECEIPT_SUBJECT, syncReceiptClocks } from '@/features/notices/receiptNotices'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import type { NoticeRequirementRule } from '@/features/packs/schema'
import { townToday } from '@/features/town/today'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type ProofError =
  | 'forbidden'
  | { methodNotAllowed: string[] }
  | 'reference_required'
  | 'future_date'
  | 'document_not_found'
  | 'wrong_document'
  | 'item_not_found'
  | 'additional_needs_window'

export interface ProofInput {
  itemIds: string[]
  method: ProofMethod
  reference: string | null
  effectiveOn: CivilDate
  documentId: string
  additional?: boolean
}

interface SetOwner {
  setId: string
  applicationId: string | null
  ownerCaseKind: CaseRef['kind'] | null
  ownerCaseId: string | null
}

async function recordsAllowedBy(tx: Tx, owner: SetOwner): Promise<string[] | null> {
  if (owner.ownerCaseKind === null || owner.ownerCaseId === null) {
    return owner.applicationId === null ? null : [owner.applicationId]
  }
  const [hearing] = await tx
    .select({ id: hearings.id, caseKind: hearings.caseKind, caseId: hearings.caseId })
    .from(hearings)
    .where(eq(hearings.noticeSetId, owner.setId))
  if (hearing !== undefined) return await applicationsServedByHearing(tx, hearing)
  return await applicationsServedBy(tx, { kind: owner.ownerCaseKind, id: owner.ownerCaseId })
}

async function proofDocumentRefusal(
  tx: Tx,
  documentId: string,
  owners: readonly SetOwner[],
): Promise<'document_not_found' | 'wrong_document' | null> {
  const [doc] = await tx
    .select({
      id: documents.id,
      recordKind: documents.recordKind,
      recordId: documents.recordId,
      docKind: documents.docKind,
    })
    .from(documents)
    .where(eq(documents.id, documentId))
  const allowed: string[][] = []
  for (const owner of owners) {
    const records = await recordsAllowedBy(tx, owner)
    if (records !== null) allowed.push(records)
  }
  const belongs =
    doc !== undefined &&
    doc.recordKind === 'application' &&
    allowed.every((records) => records.includes(doc.recordId))
  if (!belongs) return 'document_not_found'
  if (!isEvidenceKind(doc.docKind)) return 'wrong_document'
  return (await isPrintedLetter(tx, doc.id)) ? 'wrong_document' : null
}

export function ruleAllowsProofMethod(
  rule: Pick<NoticeRequirementRule, 'proofMethods'>,
  method: ProofMethod,
): boolean {
  return rule.proofMethods?.includes(method) ?? true
}

function ruleAllowsMethod(requirementKey: string, method: ProofMethod): boolean {
  const rule = loadPack().rules.find(
    (r) => r.kind === 'notice_requirement' && r.key === requirementKey,
  )
  return rule?.kind !== 'notice_requirement' || ruleAllowsProofMethod(rule, method)
}

function itemRefusal(
  input: ProofInput,
  items: readonly { channel: string; earliestOn: string | null; requirementKey: string }[],
  reference: string,
): ProofError | null {
  const refused = items.filter(
    (i) =>
      !methodAllowed(i.channel as NoticeChannel, input.method) ||
      !ruleAllowsMethod(i.requirementKey, input.method),
  )
  if (refused.length > 0) {
    return { methodNotAllowed: [...new Set(refused.map((i) => channelLabel(i.channel)))] }
  }
  if (input.additional === true && items.some((i) => i.earliestOn === null)) {
    return 'additional_needs_window'
  }
  return referenceRequired(input.method) && reference === '' ? 'reference_required' : null
}

async function liveProofs(tx: Tx, itemIds: string[]) {
  return await tx
    .select({ id: noticeProofs.id, itemId: noticeProofs.itemId })
    .from(noticeProofs)
    .where(
      and(
        inArray(noticeProofs.itemId, itemIds),
        notInArray(
          noticeProofs.id,
          sql`(select ${noticeProofSupersessions.proofId} from ${noticeProofSupersessions})`,
        ),
      ),
    )
}

export async function recordProof(
  db: Db,
  actor: Actor,
  input: ProofInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ proofIds: string[] }, ProofError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  const itemIds = [...new Set(input.itemIds)]
  if (itemIds.length === 0) return err('item_not_found')
  const reference = input.reference?.trim() ?? ''
  return await transactionResult<{ proofIds: string[] }, ProofError>(db, async (tx) => {
    await lockClosuresShared(tx)
    const items = await tx
      .select({
        id: noticeItems.id,
        channel: noticeItems.channel,
        earliestOn: noticeItems.earliestOn,
        requirementKey: noticeItems.requirementKey,
        applicationId: noticeSets.applicationId,
        ownerCaseKind: noticeSets.ownerCaseKind,
        ownerCaseId: noticeSets.ownerCaseId,
        setId: noticeSets.id,
        subjectKind: noticeSets.subjectKind,
      })
      .from(noticeItems)
      .innerJoin(noticeSets, eq(noticeSets.id, noticeItems.setId))
      .where(inArray(noticeItems.id, itemIds))
      .for('update', { of: noticeItems })
    if (items.length !== itemIds.length) return err('item_not_found')
    const refused = itemRefusal(input, items, reference)
    if (refused !== null) return err(refused)
    const today = await townToday(tx, now, signal)
    if (compareCivil(input.effectiveOn, today) > 0) return err('future_date')
    const docRefused = await proofDocumentRefusal(tx, input.documentId, items)
    if (docRefused !== null) return err(docRefused)
    const live = input.additional === true ? [] : await liveProofs(tx, itemIds)
    const proofIds: string[] = []
    for (const itemId of itemIds) {
      const [created] = await tx
        .insert(noticeProofs)
        .values({
          itemId,
          method: input.method,
          reference: reference === '' ? null : reference,
          effectiveOn: input.effectiveOn,
          documentId: input.documentId,
          recordedBy: actor.userId,
        })
        .returning({ id: noticeProofs.id })
      const proofId = created?.id ?? ''
      proofIds.push(proofId)
      for (const old of live.filter((p) => p.itemId === itemId)) {
        await tx
          .insert(noticeProofSupersessions)
          .values({ proofId: old.id, supersededByProofId: proofId })
      }
    }
    for (const setId of new Set(
      items.filter((i) => i.subjectKind === TRANSMITTAL_SUBJECT).map((i) => i.setId),
    )) {
      await syncTransmittalClock(tx, setId, signal)
    }
    for (const setId of new Set(
      items.filter((i) => i.subjectKind === RECEIPT_SUBJECT).map((i) => i.setId),
    )) {
      await syncReceiptClocks(tx, setId, signal)
    }
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'notice.proof.record',
        entityType: 'notice_item',
        entityId: itemIds[0] ?? '',
        after: { itemIds, method: input.method, effectiveOn: input.effectiveOn },
      },
      signal,
    )
    return ok({ proofIds })
  })
}
