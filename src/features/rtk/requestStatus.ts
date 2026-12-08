import type { Status } from '@/features/design/tokens'
import { acknowledgedOnly, type RequestStage, type StagedRow } from '@/features/rtk/requestStage'

export const ACKNOWLEDGED_LABEL = 'Acknowledged'

export function requestRowChipStatus(row: StagedRow, pastDue: boolean): Status {
  if (pastDue) return 'overdue'
  if (acknowledgedOnly(row)) return 'neutral'
  return row.stateCategory === 'decided' ? 'passed' : 'neutral'
}

export function requestStatusLabel(row: StagedRow & { stateLabel: string }): string {
  return acknowledgedOnly(row) ? ACKNOWLEDGED_LABEL : row.stateLabel
}

export function requestChipStatus(view: StagedRow & { current: { kind: string } | null }): Status {
  return requestRowChipStatus(view, view.current?.kind === 'overdue')
}

export function isRequestOpen(view: { stage: RequestStage }): boolean {
  return view.stage !== 'town_closed' && view.stage !== 'requester_withdrew'
}
