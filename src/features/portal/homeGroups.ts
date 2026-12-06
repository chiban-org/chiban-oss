import { type ApplicationStage, isFinished } from '@/features/applications/applicationStage'
import { formatCents } from '@/lib/money'

export type HomeGroup = 'needs_you' | 'in_progress' | 'finished'

export interface HomeFacts {
  stage: ApplicationStage
  dueCents: number
  failedInspection: boolean
  missingDocuments: readonly string[]
  board: boolean
  payAtOffice: string | null
}

function waitingText(stage: ApplicationStage): string {
  if (stage.draft) return ''
  switch (stage.category) {
    case 'intake':
    case 'open':
      return 'Waiting on the town.'
    case 'decided':
      return 'Approved. Waiting for the permit to be issued.'
    case 'active':
      return stage.entered === 'suspend' ? 'Suspended while an appeal is decided.' : 'Issued.'
    case 'closed_approved':
      return 'Complete.'
    case 'closed_denied':
      return 'Denied.'
    case 'closed_other':
      return stage.entered === 'expire' ? 'Expired.' : 'Withdrawn.'
  }
}

export function homeGroup(facts: HomeFacts): HomeGroup {
  if (facts.stage.draft || facts.dueCents > 0 || facts.failedInspection) return 'needs_you'
  if (facts.missingDocuments.length > 0) return 'needs_you'
  return isFinished(facts.stage) ? 'finished' : 'in_progress'
}

const BOARD_APPROVED = 'Approved by the board.'

export function homeNextStep(facts: HomeFacts): string {
  if (facts.stage.draft) return 'Finish the form and submit it.'
  if (facts.dueCents > 0) {
    const amount = formatCents(facts.dueCents)
    return facts.payAtOffice === null
      ? `Pay ${amount}.`
      : `Pay ${amount} at the ${facts.payAtOffice}.`
  }
  if (facts.missingDocuments.length > 0) return `Add ${facts.missingDocuments.join(', ')}.`
  if (facts.failedInspection) {
    return 'An inspection failed. Request a reinspection when the work is fixed.'
  }
  if (facts.stage.category === 'decided' && facts.board) return BOARD_APPROVED
  return waitingText(facts.stage)
}
