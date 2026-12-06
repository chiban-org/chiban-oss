import { AppError, ErrorIds } from '@/constants/errorIds'
import { stateLabel } from '@/features/applications/stateLabel'
import { CORE_STATE_CATEGORY, type CoreState, isCoreState } from '@/features/applications/states'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { loadPack } from '@/features/packs/loadPack'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { TERMINAL_CATEGORIES } from '@/features/packs/schema/stateCategories'

export interface ApplicationStatus {
  label: string
  portalLabel: string
  category: StateCategory
  terminal: boolean
  core: CoreState | null
}

export interface StatusSource {
  state: string
  stateCategory: StateCategory
  lifecycleKey: string | null
  lifecycleVersion: number | null
}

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

function coreStatus(state: CoreState): ApplicationStatus {
  const category = CORE_STATE_CATEGORY[state]
  return {
    label: stateLabel(state),
    portalLabel: stateLabel(state),
    category,
    terminal: TERMINAL.includes(category),
    core: state,
  }
}

export function coreStatusOf(state: CoreState): ApplicationStatus {
  return coreStatus(state)
}

export function applicationStatusOf(app: StatusSource): ApplicationStatus {
  const pinned = app.lifecycleKey !== null && app.lifecycleVersion !== null
  if (!pinned || app.state === PRE_FILING_STATE) {
    if (isCoreState(app.state)) return coreStatus(app.state)
    throw new AppError(ErrorIds.DB_INVARIANT, `Unknown core state ${app.state}`)
  }
  const lifecycle = pinnedLifecycle(loadPack(), app.lifecycleKey ?? '', app.lifecycleVersion ?? 0)
  const found = lifecycle.states.find((s) => s.key === app.state)
  if (found === undefined) {
    throw new AppError(
      ErrorIds.DB_INVARIANT,
      `Lifecycle ${lifecycle.key} has no state ${app.state}`,
    )
  }
  return {
    label: found.label,
    portalLabel: found.portalLabel ?? CATEGORY_PORTAL_LABELS[found.category],
    category: found.category,
    terminal: found.terminal === true || TERMINAL.includes(found.category),
    core: null,
  }
}
