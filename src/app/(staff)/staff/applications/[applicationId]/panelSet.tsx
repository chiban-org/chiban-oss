import { arrangePanels } from '@/components/layout/splitPanels'
import { historyPanels, panelPriority } from '@/features/applications/panelPriority'
import type { PlanActionKind } from '@/features/applications/plan/planTypes'
import type { StaffApplicationView } from '@/features/applications/staffApplicationView'
import type { BoardPanelData } from '@/features/boards/panelData'
import type { StandaloneDeterminations } from '@/features/determinations/standaloneForms'
import type { FollowUpsPanelData } from '@/features/followUps/panelData'
import type { ApplicationHearingsPanel } from '@/features/hearings/applicationPanel'
import type { LicenseCheckPanelData } from '@/features/licenseChecks/licenseCheckPanel'
import type { CasePanelView } from '@/features/lifecycle/panel/casePanelView'
import type { ApplicationPayments } from '@/features/payments/applicationPayments'
import type { PermitReviewPanelData } from '@/features/permitReview/panelData'
import type { DueInspection } from './dueInspection'
import type { InspectionsPanelData } from './inspectionsPanel'
import type { NotesData } from './notesData'
import type { PinnedFacts } from './pinnedFacts'
import { recordPanels } from './recordPanelList'
import type { loadRecordsData } from './recordsData'
import { workPanels } from './workPanels'

export interface RecordPanelsInput {
  view: StaffApplicationView
  records: Awaited<ReturnType<typeof loadRecordsData>>
  payments: ApplicationPayments | null
  inspections: InspectionsPanelData
  board: BoardPanelData | null
  hearings: ApplicationHearingsPanel | null
  notes: NotesData
  hosted?: ReadonlySet<PlanActionKind>
  due?: DueInspection | null
  license?: LicenseCheckPanelData | null
  determinations?: StandaloneDeterminations | null
  followUps?: FollowUpsPanelData | null
  permitReview?: PermitReviewPanelData | null
  pinned?: PinnedFacts | null
  caseSections?: { panel: CasePanelView } | null
}

export function applicationPanels(input: RecordPanelsInput) {
  const { stage } = input.view
  const board = input.board !== null
  const hasNotice = input.view.decisionNotice != null
  return arrangePanels([...workPanels(input), ...recordPanels(input)], {
    lead: panelPriority(stage, board, hasNotice),
    history: historyPanels(stage, board, hasNotice),
  })
}
