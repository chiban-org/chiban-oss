import { AppError, ErrorIds } from '@/constants/errorIds'
import { type StageRow, stageOf } from '@/features/applications/applicationStage'
import { DISCARDED_DRAFT_STATE, PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import type { HoldStatus } from '@/features/lifecycle/holds/holdStatus'
import { CASE_KIND_HOOKS } from '@/features/lifecycle/kinds/registry'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import type { CaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { TERMINAL_CATEGORIES } from '@/features/packs/schema/stateCategories'

export interface ApplicationStatus {
  label: string
  portalLabel: string
  category: StateCategory
  terminal: boolean
  entered: MovePurpose | null
  suspended: boolean
}

export type StatusSource = StageRow

export const CATEGORY_PORTAL_LABELS: Readonly<Record<StateCategory, string>> = {
  intake: 'Submitted',
  open: 'Under review',
  decided: 'Decided',
  active: 'Active',
  closed_approved: 'Closed',
  closed_denied: 'Denied',
  closed_other: 'Closed',
}

const TERMINAL: readonly StateCategory[] = TERMINAL_CATEGORIES

const DRAFT_LABEL = 'Draft'

const DRAFT_STATUS: ApplicationStatus = {
  label: DRAFT_LABEL,
  portalLabel: DRAFT_LABEL,
  category: 'intake',
  terminal: false,
  entered: null,
  suspended: false,
}

const DISCARDED_DRAFT_LABEL = 'Withdrawn'

const DISCARDED_DRAFT_STATUS: ApplicationStatus = {
  label: DISCARDED_DRAFT_LABEL,
  portalLabel: DISCARDED_DRAFT_LABEL,
  category: 'closed_other',
  terminal: true,
  entered: 'withdraw',
  suspended: false,
}

function enteredAndSuspended(app: StatusSource): Pick<ApplicationStatus, 'entered' | 'suspended'> {
  const { entered, suspended } = stageOf(app)
  return { entered, suspended }
}

export function applicationStatusOf(
  app: StatusSource,
  hold: HoldStatus | null = null,
): ApplicationStatus {
  if (app.lifecycleKey === null || app.lifecycleVersion === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, `Application in ${app.state} has no lifecycle`)
  }
  if (app.state === PRE_FILING_STATE) return DRAFT_STATUS
  const lifecycle = pinnedLifecycle(loadPack(), app.lifecycleKey, app.lifecycleVersion)
  const found = lifecycle.states.find((s) => s.key === app.state)
  if (found === undefined && app.state === DISCARDED_DRAFT_STATE) return DISCARDED_DRAFT_STATUS
  if (found === undefined) {
    throw new AppError(
      ErrorIds.DB_INVARIANT,
      `Lifecycle ${lifecycle.key} has no state ${app.state}`,
    )
  }
  return {
    label: hold?.label ?? found.label,
    portalLabel: hold?.portalLabel ?? found.portalLabel ?? CATEGORY_PORTAL_LABELS[found.category],
    category: found.category,
    terminal: found.terminal === true || TERMINAL.includes(found.category),
    ...enteredAndSuspended(app),
  }
}

export interface CaseStatus {
  label: string
  portalLabel: string
  category: StateCategory
  terminal: boolean
}

export function lifecycleStatusOf(row: CaseRow): CaseStatus {
  if (row.lifecycleKey === null || row.lifecycleVersion === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, `Case in ${row.state} has no lifecycle`)
  }
  if (row.state === PRE_FILING_STATE) return DRAFT_STATUS
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const found = lifecycle.states.find((s) => s.key === row.state)
  if (found === undefined) {
    throw new AppError(
      ErrorIds.DB_INVARIANT,
      `Lifecycle ${lifecycle.key} has no state ${row.state}`,
    )
  }
  return {
    label: found.label,
    portalLabel: found.portalLabel ?? CATEGORY_PORTAL_LABELS[found.category],
    category: found.category,
    terminal: found.terminal === true || TERMINAL.includes(found.category),
  }
}

export function caseStatusOf(row: CaseRow): CaseStatus {
  return CASE_KIND_HOOKS[row.ref.kind]?.status?.(row) ?? lifecycleStatusOf(row)
}
