import type { DbOrTx, Tx } from '@/db/client'
import type { CitationRow, CitationWithDue, FinalOrderKind, FinalOrderRow } from '@/db/schema'
import { activeEnforcementBoard } from '@/features/citations/enforcementBoard'
import { maximumFineCents, payableFineCents } from '@/features/citations/issueChecks'
import { attachDocument } from '@/features/documents/attach'
import type { DocumentActor } from '@/features/documents/types'
import { storeGeneratedBytes } from '@/features/files/ingest'
import { formatMinuteOfDay } from '@/features/hearings/labels'
import { activePack } from '@/features/packs/registry'
import type { CitationRule } from '@/features/packs/schema'
import { documentFrame } from '@/features/pdf/documentFrame'
import type { DocumentFrame } from '@/features/pdf/frame'
import type { PdfBlock } from '@/features/pdf/renderPdf'
import type { ObjectStore } from '@/features/storage/objectStore'
import { publishedTemplate } from '@/features/templates/findTemplate'
import { type DocumentInput, renderDocumentOrDefault } from '@/features/templates/templateBlocks'
import { completeTemplate } from '@/features/templates/templateChecks'
import { formatCivilDate } from '@/lib/formatDate'
import { formatCents } from '@/lib/money'

export interface CitationPdfInput {
  citation: CitationWithDue
  rule: CitationRule
  property: string
  officerTitle: string
  boardName: string
  respondentName?: string
  respondentAddress?: string
}

const paragraph = (text: string): PdfBlock => ({ kind: 'paragraph', text })

export function dateAndTime(date: string, minute: number): string {
  return `${formatCivilDate(date)} at ${formatMinuteOfDay(minute)}`
}

export function citationFineLines(c: CitationRow): string[] {
  if (c.uncontestedFineCents === null) {
    return [
      `Fine: ${formatCents(payableFineCents(c))}. This is also the most the board may impose if you contest it.`,
    ]
  }
  return [
    `Fine if you do not contest this citation: ${formatCents(payableFineCents(c))}.`,
    `Most the board may impose if you contest it: ${formatCents(maximumFineCents(c))}.`,
  ]
}

function procedureLine(input: CitationPdfInput): string {
  const c = input.citation
  return `By ${formatCivilDate(c.responseDue.due)}, pay the fine of ${formatCents(payableFineCents(c))} or ask in writing for a hearing before the ${input.boardName}. Deliver the payment or request to ${c.deliveredToOfficialName}.`
}

export function citationValues(input: CitationPdfInput): Record<string, string> {
  const c = input.citation
  return {
    'citation.number': c.number,
    'citation.issuedAt': dateAndTime(c.issuedOn, c.issuedAtMinute),
    'citation.violatorName': input.respondentName ?? c.violatorName,
    'citation.violatorAddress': input.respondentAddress ?? c.violatorAddress,
    'citation.offenseAt': dateAndTime(c.offenseOn, c.offenseAtMinute),
    'citation.ordinanceSection': c.ordinanceSection,
    'citation.officerName': c.officerName,
    'citation.uncontestedFine': formatCents(payableFineCents(c)),
    'citation.contestedMaximum': formatCents(maximumFineCents(c)),
    'citation.respondBy': formatCivilDate(c.responseDue.due),
    'citation.property': input.property,
    'citation.boardName': input.boardName,
  }
}

export function citationDocumentInput(
  input: CitationPdfInput & { frame: DocumentFrame },
): DocumentInput {
  const c = input.citation
  return {
    subtitle: c.number,
    frame: input.frame,
    context: {
      values: citationValues(input),
      sections: new Map([
        ['citation.facts', [paragraph(c.facts)]],
        ['citation.fines', citationFineLines(c).map(paragraph)],
        ['citation.procedure', [paragraph(procedureLine(input))]],
      ]),
      locked: new Map([['citation.waiver', input.rule.texts.waiver]]),
      people: new Map([
        ['code_enforcement_officer', { name: c.officerName, title: input.officerTitle }],
      ]),
    },
  }
}

export async function citationBoardName(db: DbOrTx, signal: AbortSignal): Promise<string> {
  const board = await activeEnforcementBoard(db, signal)
  if (board !== null) return board.name
  const type = activePack().manifest.boardTypes.find((t) => t.function === 'enforcement')
  return type?.label ?? 'code enforcement board'
}

export async function storeCitationDocument(
  tx: Tx,
  store: ObjectStore,
  actor: DocumentActor,
  input: CitationPdfInput,
  signal: AbortSignal,
): Promise<string> {
  const template = completeTemplate(await publishedTemplate(tx, 'citation', signal))
  const bytes = await renderDocumentOrDefault(
    'citation',
    template,
    citationDocumentInput({ ...input, frame: await documentFrame(tx, {}, signal, store) }),
  )
  const stored = await storeGeneratedBytes(tx, store, bytes, 'application/pdf', signal)
  const attached = await attachDocument(
    tx,
    actor,
    {
      target: { kind: 'enforcement_case', id: input.citation.caseId },
      title: `Citation ${input.citation.number}`,
      docKind: 'enforcement_letter',
      file: {
        sha256: stored.sha256,
        filename: `${input.citation.number}.pdf`,
        contentType: 'application/pdf',
      },
    },
    signal,
  )
  return attached.documentId
}

const OUTCOME_TEXT: Readonly<Record<FinalOrderKind, string>> = {
  hearing_dismissed: 'The citation is dismissed.',
  hearing_upheld: 'The citation is upheld.',
  default_no_response: 'No payment or written request for a hearing was received in time.',
  default_no_appearance: 'The person did not appear at the hearing.',
}

const DEFAULT_KINDS: readonly FinalOrderKind[] = ['default_no_response', 'default_no_appearance']

function orderFineCents(citation: CitationRow, order: FinalOrderRow): number | null {
  if (order.fineCents !== null) return order.fineCents
  return DEFAULT_KINDS.includes(order.kind) ? payableFineCents(citation) : null
}

function remedyLine(order: FinalOrderRow): string {
  if (order.remedyText === null) return 'None'
  if (order.fineIfNotRemediedCents === null || order.remedyDueOn === null) return order.remedyText
  return `${order.remedyText.replace(/\.$/, '')}. If this is not done by ${formatCivilDate(order.remedyDueOn)}, the board imposes a further fine of ${formatCents(order.fineIfNotRemediedCents)}.`
}

export function finalOrderDocumentInput(input: {
  citation: CitationWithDue
  order: FinalOrderRow
  rule: CitationRule
  boardName: string | null
  frame: DocumentFrame
  respondentName?: string
  respondentAddress?: string
}): DocumentInput {
  const { citation, order, rule } = input
  const fine = orderFineCents(citation, order)
  const identity = citationValues({
    citation,
    rule,
    property: '',
    officerTitle: '',
    boardName: input.boardName ?? '',
    ...(input.respondentName === undefined ? {} : { respondentName: input.respondentName }),
    ...(input.respondentAddress === undefined
      ? {}
      : { respondentAddress: input.respondentAddress }),
  })
  return {
    subtitle: citation.number,
    frame: input.frame,
    context: {
      values: {
        ...identity,
        'finalOrder.citationNumber': citation.number,
        'finalOrder.enteredOn': formatCivilDate(order.enteredOn),
        'finalOrder.outcome': OUTCOME_TEXT[order.kind],
        'finalOrder.fine': fine === null ? 'None' : formatCents(fine),
        'finalOrder.remedy': remedyLine(order),
        'finalOrder.remedyDueOn':
          order.remedyDueOn === null ? 'None' : formatCivilDate(order.remedyDueOn),
      },
      sections: new Map([
        [
          'finalOrder.findings',
          order.findings === null ? [] : [{ kind: 'paragraph', text: order.findings }],
        ],
      ]),
      locked: new Map([
        [
          'finalOrder.appealText',
          DEFAULT_KINDS.includes(order.kind) ? rule.texts.defaultOrder : rule.texts.appealRights,
        ],
      ]),
    },
  }
}
