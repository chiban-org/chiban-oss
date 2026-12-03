import { and, asc, eq } from 'drizzle-orm'
import type { ChecklistItem } from '@/components/notices/NoticeChecklist'
import type { Db } from '@/db/client'
import { documents, noticeSets } from '@/db/schema'
import { currentIssuedList } from '@/features/abutters/queries'
import {
  loadMunicipalityChoices,
  type MunicipalityChoices,
} from '@/features/boards/municipalityChoices'
import { checklistOf } from '@/features/decisions/decisionView'
import type { DeterminationScope } from '@/features/determinations/applicable'
import { type DeterminationView, determinationViews } from '@/features/determinations/panelView'
import { evidenceOf } from '@/features/documents/evidence'
import { noticeStatus } from '@/features/notices/noticeStatus'
import { type ProofMethod, proofMethodsFor } from '@/features/notices/proofMethods'
import { RECEIPT_SUBJECT, receiptSetOutOfDate } from '@/features/notices/receiptNotices'
import { hasReceiptNotices } from '@/features/notices/requirementsFor'

export interface ReceiptPanel {
  applicationId: string
  canPrepare: boolean
  prepared: boolean
  outOfDate: boolean
  checklist: ChecklistItem[]
  itemChoices: { id: string; label: string }[]
  proofMethods: ProofMethod[]
  proofChoices: { id: string; label: string }[]
  canDetermine: boolean
  determinations: DeterminationView[]
  municipalities: MunicipalityChoices
}

export async function loadReceiptPanel(
  db: Db,
  input: {
    applicationId: string
    scope: DeterminationScope | undefined
    canRecord: boolean
    canManage: boolean
  },
  signal: AbortSignal,
): Promise<ReceiptPanel | null> {
  const { applicationId, scope } = input
  if (scope === undefined || !hasReceiptNotices(scope.classification)) return null
  const [set] = await db
    .select({ id: noticeSets.id, abutterListId: noticeSets.abutterListId })
    .from(noticeSets)
    .where(
      and(eq(noticeSets.subjectKind, RECEIPT_SUBJECT), eq(noticeSets.subjectId, applicationId)),
    )
  const status = set === undefined ? null : await noticeStatus(db, set.id, signal)
  const checklist = status === null ? [] : checklistOf(status)
  const docs = await db
    .select({ id: documents.id, title: documents.title })
    .from(documents)
    .where(evidenceOf(applicationId))
    .orderBy(asc(documents.seq))
  const issuedList = await currentIssuedList(db, applicationId, signal)
  const issued = issuedList !== null
  const outOfDate = receiptSetOutOfDate(set, issuedList?.id ?? null)
  const determinations = await determinationViews(db, applicationId, 'on_receipt', scope, signal)
  return {
    applicationId,
    canPrepare: input.canRecord && issued && (set === undefined || outOfDate),
    prepared: set !== undefined,
    outOfDate,
    checklist,
    itemChoices: checklist.map((i) => ({ id: i.itemId, label: i.recipientName ?? i.channel })),
    proofMethods: proofMethodsFor(status?.items.map((i) => i.channel) ?? []),
    proofChoices: docs.map((d) => ({ id: d.id, label: d.title })),
    canDetermine: input.canManage,
    determinations,
    municipalities: await loadMunicipalityChoices(db, applicationId, signal),
  }
}
