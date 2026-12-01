import { and, asc, eq } from 'drizzle-orm'
import type { ChecklistItem } from '@/components/notices/NoticeChecklist'
import type { Db } from '@/db/client'
import { applicationMunicipalities, documents, noticeSets } from '@/db/schema'
import { currentIssuedList } from '@/features/abutters/queries'
import { getRegionalContacts } from '@/features/boards/regionalContacts'
import { checklistFor } from '@/features/decisions/decisionView'
import { answerOf, type DeterminationAnswerRow } from '@/features/determinations/answers'
import { supplierDetermination } from '@/features/determinations/declared'
import { evidenceOf } from '@/features/documents/evidence'
import { RECEIPT_SUBJECT, receiptSetOutOfDate } from '@/features/notices/receiptNotices'
import { hasReceiptNotices } from '@/features/notices/requirementsFor'
import type { ProceedingClassification } from '@/features/packs/schema'

export interface SourceWaterPanel {
  text: string
  determination: 'within' | 'not_within' | ''
  supplierKey: string
  suppliers: { key: string; name: string }[]
}

export interface ReceiptPanel {
  applicationId: string
  canPrepare: boolean
  prepared: boolean
  outOfDate: boolean
  checklist: ChecklistItem[]
  itemChoices: { id: string; label: string }[]
  proofChoices: { id: string; label: string }[]
  canDetermine: boolean
  sourceWater: SourceWaterPanel | null
  municipalities: {
    text: string
    options: { key: string; name: string }[]
    abutting: string[]
    included: string[]
  }
}

function sourceWaterText(row: DeterminationAnswerRow | null, supplierName: string | null): string {
  if (row === null) return 'The source water protection area determination has not been recorded.'
  if (row.answer === 'not_within')
    return 'The project is not within a source water protection area.'
  return `The project is within a source water protection area. Supplier: ${supplierName ?? row.supplierKey ?? 'not named'}.`
}

function sourceWaterAnswer(row: DeterminationAnswerRow | null): SourceWaterPanel['determination'] {
  if (row?.answer === 'within' || row?.answer === 'not_within') return row.answer
  return ''
}

export async function loadReceiptPanel(
  db: Db,
  input: {
    applicationId: string
    classification: ProceedingClassification | undefined
    canRecord: boolean
    canManage: boolean
  },
  signal: AbortSignal,
): Promise<ReceiptPanel | null> {
  const { applicationId, classification } = input
  if (classification === undefined || !hasReceiptNotices(classification)) return null
  const contacts = await getRegionalContacts(db, signal)
  const supplier = supplierDetermination()
  const water = await answerOf(db, applicationId, supplier)
  const listed = await db
    .select()
    .from(applicationMunicipalities)
    .where(eq(applicationMunicipalities.applicationId, applicationId))
    .orderBy(asc(applicationMunicipalities.municipalityKey))
  const [set] = await db
    .select({ id: noticeSets.id, abutterListId: noticeSets.abutterListId })
    .from(noticeSets)
    .where(
      and(eq(noticeSets.subjectKind, RECEIPT_SUBJECT), eq(noticeSets.subjectId, applicationId)),
    )
  const checklist = set === undefined ? [] : await checklistFor(db, set.id, signal)
  const docs = await db
    .select({ id: documents.id, title: documents.title })
    .from(documents)
    .where(evidenceOf(applicationId))
    .orderBy(asc(documents.seq))
  const issuedList = await currentIssuedList(db, applicationId, signal)
  const issued = issuedList !== null
  const outOfDate = receiptSetOutOfDate(set, issuedList?.id ?? null)
  const nameOf = (key: string) => contacts.municipalities.find((m) => m.key === key)?.name ?? key
  return {
    applicationId,
    canPrepare: input.canRecord && issued && (set === undefined || outOfDate),
    prepared: set !== undefined,
    outOfDate,
    checklist,
    itemChoices: checklist.map((i) => ({ id: i.itemId, label: i.recipientName ?? i.channel })),
    proofChoices: docs.map((d) => ({ id: d.id, label: d.title })),
    canDetermine: input.canManage,
    sourceWater:
      supplier === null
        ? null
        : {
            text: sourceWaterText(
              water,
              contacts.waterSuppliers.find((s) => s.key === water?.supplierKey)?.name ?? null,
            ),
            determination: sourceWaterAnswer(water),
            supplierKey: water?.supplierKey ?? '',
            suppliers: contacts.waterSuppliers.map((s) => ({ key: s.key, name: s.name })),
          },
    municipalities: {
      text:
        listed.length === 0
          ? 'No abutting or included municipalities are recorded.'
          : `Recorded: ${listed.map((m) => `${nameOf(m.municipalityKey)} (${m.relation === 'includes' ? 'included' : 'abutting'})`).join(', ')}.`,
      options: contacts.municipalities.map((m) => ({ key: m.key, name: m.name })),
      abutting: listed.filter((m) => m.relation === 'abutting').map((m) => m.municipalityKey),
      included: listed.filter((m) => m.relation === 'includes').map((m) => m.municipalityKey),
    },
  }
}
