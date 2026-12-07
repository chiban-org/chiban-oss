import { AppError, ErrorIds } from '@/constants/errorIds'
import type {
  CitationStatus,
  EnforcementStatus,
  InspectionStatus,
  OrderStatus,
  RtkStatus,
} from '@/db/schema'
import type { StateCategory } from '@/features/packs/schema/stateCategories'

interface LegacyStatuses {
  enforcement_case: EnforcementStatus
  enforcement_order: OrderStatus
  citation: CitationStatus
  inspection: InspectionStatus
  records_request: RtkStatus
}

export type TabledLegacyKind = keyof LegacyStatuses

const LEGACY_CATEGORIES: { [K in TabledLegacyKind]: Record<LegacyStatuses[K], StateCategory> } = {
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

export function legacyCategoryOf(kind: TabledLegacyKind, status: string): StateCategory {
  const categories: Readonly<Record<string, StateCategory>> = LEGACY_CATEGORIES[kind]
  const category = categories[status]
  if (category === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'A case row has a status its kind does not have', {
      kind,
      status,
    })
  }
  return category
}

export function isLegacyStatus<K extends TabledLegacyKind>(
  kind: K,
  value: string,
): value is LegacyStatuses[K] {
  return Object.hasOwn(LEGACY_CATEGORIES[kind], value)
}

export function withStatus<K extends TabledLegacyKind, S extends LegacyStatuses[K]>(
  kind: K,
  status: S,
): { status: S; state: S; stateCategory: StateCategory } {
  return { status, state: status, stateCategory: legacyCategoryOf(kind, status) }
}

export function legacyStatusOf<K extends TabledLegacyKind>(
  kind: K,
  state: string,
): { status?: LegacyStatuses[K] } {
  return isLegacyStatus(kind, state) ? { status: state } : {}
}
