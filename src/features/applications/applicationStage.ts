import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { loadPack } from '@/features/packs/loadPack'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { TERMINAL_CATEGORIES } from '@/features/packs/schema/stateCategories'

export interface ApplicationStage {
  category: StateCategory
  draft: boolean
  entered: MovePurpose | null
}

export interface StageRow {
  state: string
  stateCategory: StateCategory
  lifecycleKey: string | null
  lifecycleVersion: number | null
}

const DISTINGUISHING_PURPOSES: readonly MovePurpose[] = ['suspend', 'expire', 'withdraw']

const UNPINNED_ENTERING: ReadonlyMap<string, MovePurpose> = new Map([
  ['suspended', 'suspend'],
  ['expired', 'expire'],
  ['withdrawn', 'withdraw'],
])

export function unpinnedStatesEnteredBy(purpose: MovePurpose): string[] {
  return [...UNPINNED_ENTERING].filter(([, entered]) => entered === purpose).map(([state]) => state)
}

function enteringPurpose(row: StageRow): MovePurpose | null {
  if (row.lifecycleKey === null || row.lifecycleVersion === null) {
    return UNPINNED_ENTERING.get(row.state) ?? null
  }
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const entering = new Set(
    lifecycle.transitions.flatMap((t) =>
      t.purpose === undefined || t.to === undefined || !targets(t.to).includes(row.state)
        ? []
        : [t.purpose],
    ),
  )
  return DISTINGUISHING_PURPOSES.find((purpose) => entering.has(purpose)) ?? null
}

function targets(to: string | Record<string, string>): string[] {
  return typeof to === 'string' ? [to] : Object.values(to)
}

export function stageOf(row: StageRow): ApplicationStage {
  const draft = row.state === PRE_FILING_STATE
  return { category: row.stateCategory, draft, entered: draft ? null : enteringPurpose(row) }
}

export const isFinished = (stage: ApplicationStage): boolean =>
  TERMINAL_CATEGORIES.some((category) => category === stage.category)

export const isSuspendedStage = (stage: ApplicationStage): boolean =>
  stage.category === 'active' && stage.entered === 'suspend'

export const isInForce = (stage: ApplicationStage): boolean =>
  stage.category === 'active' && stage.entered !== 'suspend'

export const isUnderReview = (stage: ApplicationStage): boolean =>
  !stage.draft && (stage.category === 'intake' || stage.category === 'open')
