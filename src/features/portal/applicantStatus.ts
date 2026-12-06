import {
  type ApplicationStage,
  isInForce,
  isSuspendedStage,
} from '@/features/applications/applicationStage'
import type { ItemStatus } from '@/features/applications/documentChecklist'
import type { DocumentStage } from '@/features/applications/documentItemSchema'
import { formatCivilDate } from '@/lib/formatDate'
import { formatCents } from '@/lib/money'
import type { CivilDate } from '@/types/civilDate'

export type ApplicantAction = 'submit' | 'pay' | 'inspect' | 'documents'

export interface ApplicantNow {
  task: string
  note: string | null
  action: ApplicantAction
}

export interface ApplicantStatus {
  sentence: string
  now: ApplicantNow | null
}

export interface ApplicantStatusInput {
  stage: ApplicationStage
  board: boolean
  dueCents: number
  missingDocuments: readonly string[]
  decisionDue: CivilDate | null
  decisionLate: boolean
  canRequestInspection: boolean
  payAtOffice?: string | null
}

export const DECISION_LATE_TEXT =
  'That date has passed. Call the land use office to ask when to expect the decision.'

function outcomeOf(stage: ApplicationStage): string | undefined {
  if (isSuspendedStage(stage)) return 'Suspended while an appeal is decided.'
  switch (stage.category) {
    case 'closed_denied':
      return 'Denied.'
    case 'closed_other':
      return stage.entered === 'expire' ? 'Expired.' : 'Withdrawn.'
    case 'closed_approved':
      return 'Closed. The permit is complete.'
    case 'intake':
    case 'open':
    case 'decided':
    case 'active':
      return undefined
  }
}

function waitingSentence(input: ApplicantStatusInput): string {
  if (input.board) {
    return input.stage.category === 'intake'
      ? 'Filed. Waiting on the town to accept it for the board.'
      : 'Waiting on the board. Hearing and decision dates appear below once they are set.'
  }
  return 'Waiting on the town to review it.'
}

function withDecisionDate(sentence: string, input: ApplicantStatusInput): string {
  if (input.decisionDue === null) return sentence
  const due = `${sentence} The town's decision is due ${formatCivilDate(input.decisionDue)}.`
  return input.decisionLate ? `${due} ${DECISION_LATE_TEXT}` : due
}

function paySentence(input: ApplicantStatusInput, amount: string): string {
  const office = input.payAtOffice ?? null
  const where = office === null ? '' : ` Pay it at the ${office}.`
  const outcome = outcomeOf(input.stage)
  if (outcome !== undefined) {
    return `${outcome} ${amount} in fees charged before the decision is still owed.${where}`
  }
  if (input.stage.category === 'decided' && !input.board) {
    const at = office === null ? '' : ` at the ${office}`
    return `Approved. Pay ${amount}${at} to have the permit issued.`
  }
  if (input.stage.category === 'decided')
    return `Approved by the board. A fee of ${amount} is due.${where}`
  if (isInForce(input.stage)) return `Issued. A balance of ${amount} is still due.${where}`
  return withDecisionDate(`Submitted. A fee of ${amount} is due.${where}`, input)
}

function plainSentence(input: ApplicantStatusInput): string {
  const outcome = outcomeOf(input.stage)
  if (outcome !== undefined) return outcome
  if (input.stage.draft) return 'Not sent to the town yet.'
  if (input.stage.category === 'decided') {
    return input.board ? 'Approved by the board.' : 'Approved. The town will issue the permit.'
  }
  if (isInForce(input.stage)) {
    if (input.canRequestInspection) {
      return 'Issued. Request an inspection when the work is ready for one.'
    }
    return input.board ? 'Approved.' : 'Issued. Nothing is waiting on you.'
  }
  return withDecisionDate(waitingSentence(input), input)
}

function documentsStep(input: ApplicantStatusInput): ApplicantNow | null {
  if (input.missingDocuments.length === 0) return null
  const list = input.missingDocuments.join(', ')
  const lead = input.stage.draft ? 'Still needed before you submit' : 'Still needed'
  return { task: 'Add the missing documents', note: `${lead}: ${list}.`, action: 'documents' }
}

function nowStep(input: ApplicantStatusInput): ApplicantNow | null {
  if (input.dueCents > 0 && (input.payAtOffice ?? null) === null) {
    return { task: `Pay ${formatCents(input.dueCents)}`, note: null, action: 'pay' }
  }
  const documents = documentsStep(input)
  if (documents !== null) return documents
  if (input.stage.draft) {
    return { task: 'Check your answers and submit', note: null, action: 'submit' }
  }
  if (isInForce(input.stage) && input.canRequestInspection) {
    return { task: 'Request an inspection', note: null, action: 'inspect' }
  }
  return null
}

export function applicantStatus(input: ApplicantStatusInput): ApplicantStatus {
  const sentence =
    input.dueCents > 0 ? paySentence(input, formatCents(input.dueCents)) : plainSentence(input)
  return { sentence, now: nowStep(input) }
}

function askedStages(stage: ApplicationStage): readonly DocumentStage[] {
  if (stage.draft) return ['to_file']
  if (stage.category === 'intake' || stage.category === 'open')
    return ['to_file', 'before_decision']
  if (stage.category === 'decided') return ['before_issue']
  return isInForce(stage) ? ['before_co'] : []
}

export function missingNow(
  rows: readonly { label: string; stage: DocumentStage; status: ItemStatus; open: boolean }[],
  stage: ApplicationStage,
): string[] {
  const asked = askedStages(stage)
  return rows
    .filter((r) => r.open && r.status === 'missing' && asked.includes(r.stage))
    .map((r) => r.label)
}
