import { enforcementCaseLifecycle } from '@/features/enforcement/caseLifecycle'
import type { ChipRow } from '@/features/enforcement/chipStatus'
import type { StateCategory } from '@/features/packs/schema/stateCategories'

export type TabledKind =
  | 'enforcement_case'
  | 'enforcement_order'
  | 'citation'
  | 'inspection'
  | 'records_request'

const CATEGORIES: Record<TabledKind, Readonly<Record<string, StateCategory>>> = {
  enforcement_case: {
    intake: 'intake',
    investigating: 'open',
    violation_found: 'open',
    no_violation: 'decided',
    order_issued: 'active',
    in_court: 'active',
    resolved: 'decided',
    closed: 'closed_other',
  },
  enforcement_order: {
    draft: 'intake',
    issued: 'active',
    served: 'active',
    answered: 'active',
    filed_with_court: 'active',
    motion_filed: 'active',
    judgment: 'decided',
    annulled: 'closed_other',
    withdrawn: 'closed_other',
    complied: 'closed_approved',
  },
  citation: {
    issued: 'open',
    paid: 'closed_approved',
    hearing_requested: 'open',
    final_order: 'closed_other',
    withdrawn: 'closed_other',
  },
  inspection: {
    requested: 'intake',
    scheduled: 'open',
    passed: 'closed_approved',
    failed: 'closed_other',
    cancelled: 'closed_other',
  },
  records_request: {
    open: 'open',
    responded: 'decided',
    awaiting_decision: 'open',
    closed: 'closed_other',
    withdrawn: 'closed_other',
  },
}

export function categoryOfState(kind: TabledKind, state: string): StateCategory {
  const category = CATEGORIES[kind][state]
  if (category === undefined) throw new TypeError(`${kind} has no state ${state} in the test table`)
  return category
}

export function withState(
  kind: TabledKind,
  state: string,
): { state: string; stateCategory: StateCategory } {
  return { state, stateCategory: categoryOfState(kind, state) }
}

export function caseRowAt(state: string): ChipRow {
  const lifecycle = enforcementCaseLifecycle()
  return {
    state,
    stateCategory: categoryOfState('enforcement_case', state),
    lifecycleKey: lifecycle.key,
    lifecycleVersion: lifecycle.version,
  }
}
