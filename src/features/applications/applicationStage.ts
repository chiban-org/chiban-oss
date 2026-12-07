import { AppError, ErrorIds } from '@/constants/errorIds'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { loadPack } from '@/features/packs/loadPack'
import type { Lifecycle } from '@/features/packs/schema/lifecycle'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { TERMINAL_CATEGORIES } from '@/features/packs/schema/stateCategories'

export interface ApplicationStage {
  category: StateCategory
  draft: boolean
  entered: MovePurpose | null
}

export interface StageColumns {
  state: string
  stateCategory: StateCategory
  lifecycleKey: string | null
  lifecycleVersion: number | null
}

export interface StageRow extends StageColumns {
  recordedEntry: MovePurpose | null
  suspended: boolean
}

const DISTINGUISHING_PURPOSES: readonly MovePurpose[] = ['suspend', 'expire', 'withdraw']

export const READ_RECORDED_ENTRY = 'recorded'

export function distinguishingPurpose(purpose: MovePurpose | null | undefined): MovePurpose | null {
  return purpose != null && DISTINGUISHING_PURPOSES.includes(purpose) ? purpose : null
}

function targets(to: string | Record<string, string>): string[] {
  return typeof to === 'string' ? [to] : Object.values(to)
}

export function entryOfState(
  lifecycle: Lifecycle,
  state: string,
): MovePurpose | null | typeof READ_RECORDED_ENTRY {
  const entering = new Set(
    lifecycle.transitions.flatMap((t) =>
      t.to === undefined || !targets(t.to).includes(state)
        ? []
        : [distinguishingPurpose(t.purpose)],
    ),
  )
  if (entering.size > 1) return READ_RECORDED_ENTRY
  return [...entering][0] ?? null
}

function enteringPurpose(row: StageRow): MovePurpose | null {
  if (row.lifecycleKey === null || row.lifecycleVersion === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, `Application in ${row.state} has no lifecycle`)
  }
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const entry = entryOfState(lifecycle, row.state)
  if (entry !== READ_RECORDED_ENTRY) return entry
  return distinguishingPurpose(row.recordedEntry)
}

function enteredOf(row: StageRow): MovePurpose | null {
  if (row.suspended && row.stateCategory === 'active') return 'suspend'
  return enteringPurpose(row)
}

export function stageOf(row: StageRow): ApplicationStage {
  const draft = row.state === PRE_FILING_STATE
  return { category: row.stateCategory, draft, entered: draft ? null : enteredOf(row) }
}

export const isFinished = (stage: ApplicationStage): boolean =>
  TERMINAL_CATEGORIES.some((category) => category === stage.category)

export const isSuspendedStage = (stage: ApplicationStage): boolean =>
  stage.category === 'active' && stage.entered === 'suspend'

export const isInForce = (stage: ApplicationStage): boolean =>
  stage.category === 'active' && stage.entered !== 'suspend'

export const isUnderReview = (stage: ApplicationStage): boolean =>
  !stage.draft && (stage.category === 'intake' || stage.category === 'open')
