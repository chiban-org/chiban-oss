import { type ApplicationStage, isFinished, isSuspendedStage } from './applicationStage'

export type PanelKey =
  | 'reviewers'
  | 'board'
  | 'hearings'
  | 'completeness'
  | 'clocks'
  | 'decisionNotice'
  | 'notes'
  | 'activity'
  | 'conditions'
  | 'fees'
  | 'inspections'
  | 'documents'
  | 'parties'
  | 'edition'
  | 'regional'
  | 'appeals'
  | 'records'

const OUTCOME: readonly PanelKey[] = ['decisionNotice', 'documents', 'inspections']
const REVIEW: readonly PanelKey[] = [
  'reviewers',
  'completeness',
  'clocks',
  'decisionNotice',
  'fees',
]
const ISSUED: readonly PanelKey[] = [
  'decisionNotice',
  'inspections',
  'conditions',
  'fees',
  'appeals',
]
const SUSPENDED: readonly PanelKey[] = ['appeals', 'inspections', 'conditions', 'fees']
const BOARD_BEFORE_DECISION: readonly PanelKey[] = ['board', 'hearings', 'clocks']

type Phase = 'draft' | 'review' | 'decided' | 'issued' | 'suspended' | 'outcome'

const PERMIT_PRIORITY: Record<Phase, readonly PanelKey[]> = {
  draft: ['parties', 'fees', 'documents'],
  review: REVIEW,
  decided: ['decisionNotice', 'conditions', 'fees', 'edition', 'regional'],
  issued: ISSUED,
  suspended: SUSPENDED,
  outcome: OUTCOME,
}

const BOARD_OUTCOME: readonly PanelKey[] = ['documents', 'hearings']

const BOARD_PRIORITY: Record<Phase, readonly PanelKey[]> = {
  ...PERMIT_PRIORITY,
  draft: ['board', 'parties', 'fees'],
  review: BOARD_BEFORE_DECISION,
  decided: ['board', 'conditions', 'fees', 'hearings'],
  outcome: BOARD_OUTCOME,
}

const HISTORY: readonly PanelKey[] = ['activity', 'records', 'parties']

function phaseOf(stage: ApplicationStage): Phase {
  if (stage.draft) return 'draft'
  if (isFinished(stage)) return 'outcome'
  if (stage.category === 'decided') return 'decided'
  if (stage.category === 'active') return isSuspendedStage(stage) ? 'suspended' : 'issued'
  return 'review'
}

export function panelPriority(
  stage: ApplicationStage,
  board: boolean,
  hasNotice = false,
): PanelKey[] {
  return [...(board ? BOARD_PRIORITY : PERMIT_PRIORITY)[phaseOf(stage)]].filter(
    (key) => hasNotice || key !== 'decisionNotice',
  )
}

export function historyPanels(
  stage: ApplicationStage,
  board: boolean,
  hasNotice = false,
): PanelKey[] {
  const lead = panelPriority(stage, board, hasNotice)
  return HISTORY.filter((key) => !lead.includes(key))
}
