import { and, eq, isNotNull, isNull, or, type SQL } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { inspections } from '@/db/schema'
import type { Status } from '@/features/design/tokens'
import { inspectionLifecycleOf } from '@/features/inspections/inspectionLifecycle'
import { pinnedLifecycle, stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { loadPack } from '@/features/packs/loadPack'

export const INSPECTION_STANDINGS = [
  'awaiting_booking',
  'booked',
  'passed',
  'failed',
  'cancelled',
] as const
export type InspectionStanding = (typeof INSPECTION_STANDINGS)[number]

export interface StandingColumns {
  stateCategory: string
  cancelReason: string | null
}

export function standingOf(row: StandingColumns): InspectionStanding {
  if (row.stateCategory === 'intake') return 'awaiting_booking'
  if (row.stateCategory === 'open') return 'booked'
  if (row.stateCategory === 'closed_approved') return 'passed'
  if (row.stateCategory === 'closed_other')
    return row.cancelReason === null ? 'failed' : 'cancelled'
  throw new AppError(ErrorIds.DB_INVARIANT, 'An inspection is in a category it cannot reach', {
    category: row.stateCategory,
  })
}

export function isOpenStanding(standing: InspectionStanding): boolean {
  return standing === 'awaiting_booking' || standing === 'booked'
}

export function hasResult(standing: InspectionStanding): boolean {
  return standing === 'passed' || standing === 'failed'
}

function standingSql(standing: InspectionStanding): SQL {
  switch (standing) {
    case 'awaiting_booking':
      return eq(inspections.stateCategory, 'intake')
    case 'booked':
      return eq(inspections.stateCategory, 'open')
    case 'passed':
      return eq(inspections.stateCategory, 'closed_approved')
    case 'failed':
      return and(
        eq(inspections.stateCategory, 'closed_other'),
        isNull(inspections.cancelReason),
      ) as SQL
    case 'cancelled':
      return and(
        eq(inspections.stateCategory, 'closed_other'),
        isNotNull(inspections.cancelReason),
      ) as SQL
  }
}

export function standingIn(...standings: InspectionStanding[]): SQL {
  const [only, ...rest] = standings.map(standingSql)
  if (only === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'A standing filter names no standing')
  }
  return rest.length === 0 ? only : (or(only, ...rest) as SQL)
}

export interface LabelColumns {
  state: string
  lifecycleKey: string | null
  lifecycleVersion: number | null
}

export function inspectionStateLabel(row: LabelColumns): string {
  const pack = loadPack()
  const lifecycle =
    row.lifecycleKey === null || row.lifecycleVersion === null
      ? inspectionLifecycleOf(pack)
      : pinnedLifecycle(pack, row.lifecycleKey, row.lifecycleVersion)
  return stateOf(lifecycle, row.state).label
}

export function standingChip(standing: InspectionStanding): Status {
  if (standing === 'passed') return 'passed'
  return standing === 'failed' ? 'failed' : 'neutral'
}
