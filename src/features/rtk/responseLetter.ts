import { asc, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx } from '@/db/client'
import {
  documents,
  rtkReleaseItems,
  rtkReleases,
  rtkRequests,
  rtkTimeStatements,
  rtkWithholdings,
} from '@/db/schema'
import { activePack } from '@/features/packs/registry'
import { OTHER_LAW_EXEMPTION_KEY } from '@/features/packs/schema'
import { documentFrame } from '@/features/pdf/documentFrame'
import type { FrameContact } from '@/features/pdf/frame'
import type { PdfBlock } from '@/features/pdf/renderPdf'
import { OTHER_LAW_EXEMPTION_LABEL, packExemptions } from '@/features/rtk/exemptions'
import { residencyDenialBlocks } from '@/features/rtk/residencyLetter'
import { publishedTemplate } from '@/features/templates/findTemplate'
import { type DocumentInput, renderDocumentOrDefault } from '@/features/templates/templateBlocks'
import { townToday } from '@/features/town/today'
import { formatCivilDate } from '@/lib/formatDate'
import { formatCents } from '@/lib/money'

type Withholding = typeof rtkWithholdings.$inferSelect

export function exemptionLabel(w: Pick<Withholding, 'exemptionKey' | 'otherCitation'>): {
  label: string
  citation: string
} {
  if (w.exemptionKey === OTHER_LAW_EXEMPTION_KEY) {
    return { label: OTHER_LAW_EXEMPTION_LABEL, citation: w.otherCitation ?? '' }
  }
  const found = packExemptions().find((e) => e.key === w.exemptionKey)
  return { label: found?.label ?? w.exemptionKey, citation: found?.citation.label ?? '' }
}

const RELEASE_METHOD_LABELS: Record<(typeof rtkReleases.$inferSelect)['method'], string> = {
  inspection: 'Inspection at the town office',
  paper: 'Paper copy',
  electronic_link: 'Link sent by email',
  email: 'Email attachment',
}

const KIND_SENTENCES: Record<string, string> = {
  acknowledged: 'The town has received your request.',
  made_available: 'The records you requested are available to you.',
  website_reference: 'The records you requested are posted on the town website.',
  denied: 'The town cannot provide some or all of the records you requested.',
  time_statement: 'The town needs more time to respond to your request.',
}

function withholdingBlocks(withholdings: Withholding[]): PdfBlock[] {
  if (withholdings.length === 0) return []
  return [
    {
      kind: 'table',
      columns: ['Record', 'Exemption', 'Explanation'],
      rows: withholdings.map((w) => {
        const e = exemptionLabel(w)
        return [
          `${w.recordDescription}${w.scope === 'redacted' ? ' (redacted)' : ''}`,
          `${e.label} (${e.citation})`,
          w.explanation,
        ]
      }),
    },
  ]
}

const RELEASE_SENTENCE = 'The town is releasing the records listed below.'
const NO_NAME_ADDRESSEE = 'The requester'

export type LetterOccasion = 'response' | 'release' | 'denial'

export interface LetterOptions {
  occasion?: LetterOccasion
  now?: Date
}

type Request = typeof rtkRequests.$inferSelect
type TimeStatement = typeof rtkTimeStatements.$inferSelect

export function answerLine(contact: Pick<FrameContact, 'email' | 'phone'>): string | null {
  const parts = [contact.email.trim(), contact.phone.trim()].filter((p) => p !== '')
  return parts.length === 0 ? null : `Answer the town at ${parts.join(' or ')}.`
}

function questionBlocks(question: string, contact: FrameContact): PdfBlock[] {
  const line = answerLine(contact)
  return [
    { kind: 'fields', rows: [{ label: 'Question for you', value: question }] },
    ...(line === null ? [] : [{ kind: 'paragraph' as const, text: line }]),
  ]
}

function addresseeOf(name: string | null): string {
  const trimmed = name?.trim() ?? ''
  return trimmed === '' ? NO_NAME_ADDRESSEE : trimmed
}

function leadSentence(request: Request, occasion: LetterOccasion): string | null {
  if (occasion === 'release') return RELEASE_SENTENCE
  const kind = request.deniedOn === null ? request.firstResponseKind : 'denied'
  return kind === null ? null : (KIND_SENTENCES[kind] ?? '')
}

function responseBlocks(
  request: Request,
  occasion: LetterOccasion,
  contact: FrameContact,
): PdfBlock[] {
  const kind = request.deniedOn === null ? request.firstResponseKind : 'denied'
  const blocks: PdfBlock[] = []
  const lead = leadSentence(request, occasion)
  if (lead !== null) blocks.push({ kind: 'paragraph', text: lead })
  if (kind === 'denied') blocks.push(...residencyDenialBlocks(request))
  if (occasion !== 'release' && kind === 'acknowledged' && request.clarificationQuestion !== null) {
    blocks.push(...questionBlocks(request.clarificationQuestion, contact))
  }
  if (request.deniedOn !== null) {
    blocks.push({
      kind: 'fields',
      rows: [{ label: 'Denied on', value: formatCivilDate(request.deniedOn) }],
    })
  }
  if (occasion !== 'release' && kind === 'website_reference' && request.firstResponseUrl !== null) {
    blocks.push({
      kind: 'fields',
      rows: [{ label: 'Web address', value: request.firstResponseUrl }],
    })
  }
  return blocks
}

function statementHistory(statements: TimeStatement[]): PdfBlock[] {
  return statements.map((s) => ({
    kind: 'paragraph',
    text: `On ${formatCivilDate(s.statedOn)} the town said it needed until ${formatCivilDate(s.statedDate)}.`,
  }))
}

function inspectionRows(s: TimeStatement): { label: string; value: string }[] {
  return [
    ...(s.inspectionPlace === null
      ? []
      : [{ label: 'Place of inspection', value: s.inspectionPlace }]),
    ...(s.inspectionTime === null
      ? []
      : [{ label: 'Time of inspection', value: s.inspectionTime }]),
  ]
}

function statementBlocks(statements: TimeStatement[], asHistory: boolean): PdfBlock[] {
  if (asHistory) return statementHistory(statements)
  const blocks: PdfBlock[] = []
  for (const s of statements) {
    blocks.push({ kind: 'heading', text: 'Time the town needs' })
    blocks.push({
      kind: 'fields',
      rows: [
        { label: 'Statement made', value: formatCivilDate(s.statedOn) },
        { label: activePack().labels.timeStatementDateLabel, value: formatCivilDate(s.statedDate) },
        { label: 'Reason', value: s.delayReason },
        ...inspectionRows(s),
      ],
    })
    if (s.costEstimate.length > 0) {
      blocks.push({
        kind: 'table',
        columns: ['Estimated charge', 'Amount'],
        rows: [
          ...s.costEstimate.map((c) => [c.label, formatCents(c.cents)]),
          ['Total', formatCents(s.costEstimate.reduce((sum, c) => sum + c.cents, 0))],
        ],
      })
    }
  }
  return blocks
}

async function releasedBlocks(db: DbOrTx, requestId: string): Promise<PdfBlock[]> {
  const released = await db
    .select({
      sequence: rtkReleases.sequence,
      releasedOn: rtkReleases.releasedOn,
      method: rtkReleases.method,
      title: documents.title,
    })
    .from(rtkReleaseItems)
    .innerJoin(rtkReleases, eq(rtkReleases.id, rtkReleaseItems.releaseId))
    .innerJoin(documents, eq(documents.id, rtkReleaseItems.documentId))
    .where(eq(rtkReleases.requestId, requestId))
    .orderBy(asc(rtkReleases.sequence), asc(rtkReleaseItems.position))
  if (released.length === 0) return []
  return [
    {
      kind: 'table',
      columns: ['Release', 'Date', 'How', 'Record'],
      rows: released.map((r) => [
        String(r.sequence),
        formatCivilDate(r.releasedOn),
        RELEASE_METHOD_LABELS[r.method],
        r.title,
      ]),
    },
  ]
}

export async function responseLetterInput(
  db: DbOrTx,
  requestId: string,
  signal: AbortSignal,
  options: LetterOptions = {},
): Promise<DocumentInput> {
  const { occasion = 'response', now = new Date() } = options
  signal.throwIfAborted()
  const [request] = await db.select().from(rtkRequests).where(eq(rtkRequests.id, requestId))
  if (request === undefined) {
    throw new AppError(ErrorIds.RTK_INVARIANT, 'No such request for a response letter', {
      requestId,
    })
  }
  const statements = await db
    .select()
    .from(rtkTimeStatements)
    .where(eq(rtkTimeStatements.requestId, requestId))
    .orderBy(asc(rtkTimeStatements.statedOn))
  const withholdings = await db
    .select()
    .from(rtkWithholdings)
    .where(eq(rtkWithholdings.requestId, requestId))
    .orderBy(asc(rtkWithholdings.createdAt))
  const frame = await documentFrame(db, {}, signal)
  const history = request.deniedOn !== null || occasion === 'release'
  return {
    subtitle: request.number,
    frame,
    context: {
      values: {
        'rtk.number': request.number,
        'rtk.receivedOn': formatCivilDate(request.receivedOn),
        'rtk.description': request.description,
        'rtk.letterDate': formatCivilDate(await townToday(db, now, signal)),
        'rtk.requesterName': addresseeOf(request.requesterName),
      },
      sections: new Map([
        ['rtk.response', responseBlocks(request, occasion, frame.contact)],
        ['rtk.timeStatements', statementBlocks(statements, history)],
        ['rtk.released', await releasedBlocks(db, requestId)],
        ['rtk.withheld', withholdingBlocks(withholdings)],
      ]),
    },
  }
}

export async function buildResponseLetter(
  db: DbOrTx,
  requestId: string,
  signal: AbortSignal,
  options: LetterOptions = {},
): Promise<Uint8Array> {
  const input = await responseLetterInput(db, requestId, signal, options)
  const template = await publishedTemplate(db, 'rtk_response', signal)
  return await renderDocumentOrDefault('rtk_response', template, input)
}
