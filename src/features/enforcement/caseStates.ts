import type { EnforcementStatus } from '@/db/schema'
import { enforcementCaseLifecycle } from '@/features/enforcement/caseLifecycle'
import type { CaseStage } from '@/features/enforcement/caseListParams'
import { CASE_STATUS_LABELS } from '@/features/enforcement/labels'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { loadPack } from '@/features/packs/loadPack'
import type { Lifecycle, LifecycleState } from '@/features/packs/schema'
import { type StateCategory, TERMINAL_CATEGORIES } from '@/features/packs/schema/stateCategories'

export interface LabelledRow {
  status: EnforcementStatus
  state: string
  lifecycleKey: string | null
  lifecycleVersion: number | null
}

export function caseStateLabel(row: LabelledRow): string {
  if (row.lifecycleKey === null || row.lifecycleVersion === null) {
    return CASE_STATUS_LABELS[row.status]
  }
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  return lifecycle.states.find((s) => s.key === row.state)?.label ?? CASE_STATUS_LABELS[row.status]
}

export function isTerminalCategory(category: StateCategory): boolean {
  return (TERMINAL_CATEGORIES as readonly string[]).includes(category)
}

export function caseEnded(category: StateCategory): boolean {
  return category === 'decided' || isTerminalCategory(category)
}

const FINDING_CATEGORIES: readonly StateCategory[] = ['open', 'active']

export function findingsOpenIn(category: StateCategory): boolean {
  return FINDING_CATEGORIES.includes(category)
}

const LIVE_CATEGORIES: readonly StateCategory[] = ['intake', 'open', 'active']

export function caseIsLive(category: StateCategory): boolean {
  return LIVE_CATEGORIES.includes(category)
}

export function targetsOf(lifecycle: Lifecycle, purposes: readonly MovePurpose[]): string[] {
  return lifecycle.transitions.flatMap((t) => {
    if (t.purpose === undefined || !purposes.includes(t.purpose) || t.to === undefined) return []
    return typeof t.to === 'string' ? [t.to] : Object.values(t.to)
  })
}

export function arrivingPurposes(lifecycle: Lifecycle, state: string): MovePurpose[] {
  return lifecycle.transitions.flatMap((t) => {
    if (t.purpose === undefined || t.to === undefined) return []
    const to = typeof t.to === 'string' ? [t.to] : Object.values(t.to)
    return to.includes(state) ? [t.purpose] : []
  })
}

export function caseStateKeys(lifecycle: Lifecycle = enforcementCaseLifecycle()): string[] {
  return lifecycle.states.map((s) => s.key)
}

interface StageRoles {
  orders: readonly string[]
  courts: readonly string[]
}

const STAGE_TEST: Record<CaseStage, (state: LifecycleState, roles: StageRoles) => boolean> = {
  open: (state) => caseIsLive(state.category),
  order: (state, roles) => roles.orders.includes(state.key),
  court: (state, roles) => roles.courts.includes(state.key),
  closed: (state) => caseEnded(state.category),
  all: () => false,
}

export function caseStageStates(
  stage: CaseStage,
  lifecycle: Lifecycle = enforcementCaseLifecycle(),
): string[] {
  const roles = {
    orders: targetsOf(lifecycle, ['record_order']),
    courts: targetsOf(lifecycle, ['court_by_order', 'enter_court']),
  }
  return lifecycle.states.filter((s) => STAGE_TEST[stage](s, roles)).map((s) => s.key)
}

export function purposesArriving(row: Omit<LabelledRow, 'status'>): MovePurpose[] {
  if (row.lifecycleKey === null || row.lifecycleVersion === null) return []
  return arrivingPurposes(
    pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion),
    row.state,
  )
}
