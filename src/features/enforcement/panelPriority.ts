import { caseLifecycleOf, isTerminalCategory, targetsOf } from '@/features/enforcement/caseStates'
import type { ChipRow } from '@/features/enforcement/chipStatus'

export type CasePanelKey =
  | 'complaints'
  | 'notes'
  | 'findings'
  | 'orders'
  | 'appeals'
  | 'fines'
  | 'counsel'
  | 'documents'
  | 'citations'

type PanelStage = 'investigation' | 'violation' | 'cleared' | 'order' | 'court' | 'after_court'

const INVESTIGATION: readonly CasePanelKey[] = ['notes', 'complaints', 'findings']
const AFTER_COURT: readonly CasePanelKey[] = ['orders', 'documents']

const PRIORITY: Record<PanelStage, readonly CasePanelKey[]> = {
  investigation: INVESTIGATION,
  violation: ['findings', 'documents'],
  cleared: ['findings', 'notes', 'complaints'],
  order: ['orders', 'documents'],
  court: ['orders', 'fines', 'counsel'],
  after_court: AFTER_COURT,
}

const SHOWS_HISTORY: ReadonlySet<PanelStage> = new Set<PanelStage>([
  'order',
  'court',
  'after_court',
])
const HISTORY: readonly CasePanelKey[] = ['complaints', 'notes']

function panelStage(row: ChipRow): PanelStage {
  const lifecycle = caseLifecycleOf(row)
  const reaches = (purposes: Parameters<typeof targetsOf>[1]) =>
    targetsOf(lifecycle, purposes).includes(row.state)
  if (isTerminalCategory(row.stateCategory)) return 'after_court'
  if (row.stateCategory === 'decided') return reaches(['clear']) ? 'cleared' : 'after_court'
  if (reaches(['court_by_order', 'enter_court'])) return 'court'
  if (reaches(['record_order'])) return 'order'
  if (row.stateCategory === 'open' && reaches(['find_violation'])) return 'violation'
  return 'investigation'
}

export function casePanelPriority(row: ChipRow, stayed: boolean): CasePanelKey[] {
  const stage = PRIORITY[panelStage(row)]
  return stayed ? ['appeals', ...stage.filter((key) => key !== 'appeals')] : [...stage]
}

export function caseHistoryPanels(row: ChipRow, stayed: boolean): CasePanelKey[] {
  if (!SHOWS_HISTORY.has(panelStage(row))) return []
  const lead = casePanelPriority(row, stayed)
  return HISTORY.filter((key) => !lead.includes(key))
}
