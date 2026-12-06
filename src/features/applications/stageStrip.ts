import type { Stage } from '@/components/layout/StageStrip'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { type ApplicationStage, isFinished, isSuspendedStage } from './applicationStage'

export type { Stage }

export interface StageInput {
  stage: ApplicationStage
  substep: string | null
  board: boolean
  allowsDirectIssue: boolean
  completeness: boolean
  receivedDate: string | null
  completedDate: string | null
  issuedOn: string | null
  overdue: boolean
}

interface Milestone {
  key: string
  label: string
  done: (input: StageInput, rank: number) => boolean
}

const DRAFT_RANK = 0
const FILED = 1
const REVIEW = 2
const DECIDED = 3
const ISSUED = 4
const CLOSED = 5

const CATEGORY_RANKS: Readonly<Record<StateCategory, number>> = {
  intake: FILED,
  open: REVIEW,
  decided: DECIDED,
  active: ISSUED,
  closed_approved: CLOSED,
  closed_denied: DECIDED,
  closed_other: DRAFT_RANK,
}

function rankOf(stage: ApplicationStage): number {
  return stage.draft ? DRAFT_RANK : CATEGORY_RANKS[stage.category]
}

const reached = (rank: number) => (_: StageInput, at: number) => at >= rank
const passed = (rank: number) => (_: StageInput, at: number) => at > rank

const PERMIT_STEPS: readonly (Milestone & { category: StateCategory; direct: boolean })[] = [
  { key: 'intake', label: 'Submitted', category: 'intake', direct: true, done: reached(FILED) },
  { key: 'open', label: 'Review', category: 'open', direct: false, done: passed(REVIEW) },
  { key: 'decided', label: 'Decided', category: 'decided', direct: false, done: reached(DECIDED) },
  { key: 'active', label: 'Issued', category: 'active', direct: true, done: reached(ISSUED) },
  {
    key: 'closed_approved',
    label: 'Closed',
    category: 'closed_approved',
    direct: true,
    done: reached(CLOSED),
  },
]

const COMPLETE: Milestone = {
  key: 'complete',
  label: 'Complete',
  done: (input, rank) => input.completedDate !== null || rank >= DECIDED,
}
const INSPECTIONS: Milestone = { key: 'inspections', label: 'Inspections', done: passed(ISSUED) }

function permitSteps(input: StageInput) {
  return PERMIT_STEPS.filter((step) => step.direct || !input.allowsDirectIssue)
}

function permitMilestones(input: StageInput): Milestone[] {
  return permitSteps(input).flatMap((step) => {
    if (step.category === 'intake' && input.completeness) return [step, COMPLETE]
    if (step.category === 'active') return [step, INSPECTIONS]
    return [step]
  })
}

const BOARD_MILESTONES: Milestone[] = [
  { key: 'filed', label: 'Filed', done: reached(FILED) },
  { key: 'accepted', label: 'Accepted', done: reached(REVIEW) },
  {
    key: 'hearing',
    label: 'Hearing',
    done: (input, rank) => rank >= DECIDED || (rank === REVIEW && input.substep === 'deliberation'),
  },
  { key: 'decision', label: 'Decision', done: reached(DECIDED) },
  { key: 'appeal', label: 'Appeal period', done: reached(ISSUED) },
]

function reachedRank(input: StageInput): number {
  if (input.issuedOn !== null) return ISSUED
  if (input.completedDate !== null || input.receivedDate !== null) return FILED
  return DRAFT_RANK
}

function outcomeLabel(stage: ApplicationStage): string {
  if (stage.category === 'closed_denied') return 'Denied'
  return stage.entered === 'expire' ? 'Expired' : 'Withdrawn'
}

function outcomeOnly(input: StageInput): boolean {
  const { category } = input.stage
  return (
    isFinished(input.stage) &&
    category !== 'closed_approved' &&
    !(input.board && category === 'closed_denied')
  )
}

function marked(milestones: Milestone[], input: StageInput, rank: number): Stage[] {
  const firstOpen = milestones.findIndex((m) => !m.done(input, rank))
  return milestones.map((m, index) => {
    if (index < firstOpen || firstOpen === -1)
      return { key: m.key, label: m.label, status: 'done', overdue: false }
    const current = index === firstOpen
    return {
      key: m.key,
      label: m.label,
      status: current ? 'current' : 'upcoming',
      overdue: current && input.overdue,
    }
  })
}

function detourOf(input: StageInput): Stage | null {
  const { stage } = input
  if (stage.draft) return null
  if (isSuspendedStage(stage)) {
    return { key: 'suspended', label: 'Suspended', status: 'current', overdue: input.overdue }
  }
  if (input.board || isFinished(stage)) return null
  if (permitSteps(input).some((step) => step.category === stage.category)) return null
  const step = PERMIT_STEPS.find((s) => s.category === stage.category)
  if (step === undefined) return null
  return { key: step.key, label: step.label, status: 'current', overdue: input.overdue }
}

function detour(stages: Stage[], input: StageInput): Stage[] {
  const inserted = detourOf(input)
  if (inserted === null) return stages
  const at = stages.findIndex((s) => s.status === 'current')
  return [
    ...stages.slice(0, at),
    inserted,
    ...stages.slice(at).map((s): Stage => ({ ...s, status: 'upcoming', overdue: false })),
  ]
}

export function stagesFor(input: StageInput): Stage[] {
  const milestones = input.board ? BOARD_MILESTONES : permitMilestones(input)
  if (outcomeOnly(input)) {
    const done = marked(milestones, input, reachedRank(input)).filter((s) => s.status === 'done')
    const outcome: Stage = {
      key: input.stage.category,
      label: outcomeLabel(input.stage),
      status: 'current',
      overdue: false,
    }
    return [...done, outcome]
  }
  return detour(marked(milestones, input, rankOf(input.stage)), input)
}
