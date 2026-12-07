import type { Panel } from '@/components/layout/splitPanels'
import { hearingRequirementsUnmet } from '@/features/applications/boardRequirements'
import { meetingDeadline } from '@/features/applications/meetingDeadline'
import type { StaffApplicationView } from '@/features/applications/staffApplicationView'
import { REVIEWS_GATE_KEY } from '@/features/gates/coreGates'
import { ActivityPanel } from './activityPanel'
import { BoardPanel } from './boardPanel'
import { ClocksPanel, noDeadlines } from './clocksPanel'
import { DecisionNoticePanel } from './decisionNoticePanel'
import { DeterminationsPanel } from './determinationsPanel'
import { FollowUpsPanel } from './followUpsPanel'
import { HearingsPanel } from './hearingsPanel'
import { NotesPanel } from './notesPanel'
import type { RecordPanelsInput } from './panelSet'
import { CompletenessPanel, completenessApplies } from './panels'
import { PermitReviewPanel } from './permitReviewPanel'
import { noticePhase, showsBoardPanel } from './pinnedFacts'
import { mayAddToRecord, mayAssignReviewers } from './recordStage'
import { ReliancePanel, reliancePanelApplies } from './reliancePanel'
import { ReviewersPanel } from './reviewersPanel'

function reviewRequired(view: StaffApplicationView): boolean {
  return view.gates.some((g) =>
    g.results.some((r) => r.key === REVIEWS_GATE_KEY && r.effective === 'blocked'),
  )
}

function boardSchedulesHearing(input: RecordPanelsInput): boolean {
  const { board } = input
  if (board === null || board.acceptance === 'board_vote' || board.acceptance === 'staff') {
    return false
  }
  if (!board.canRecord || board.stage.category !== 'intake' || board.stage.draft) return false
  return input.hosted?.has('set_board_meeting') === true || showsBoardPanel(input.pinned)
}

function movesRecordDecision(input: RecordPanelsInput): boolean {
  return input.caseSections?.panel.moves.some((m) => m.form === 'board_decision') === true
}

function hearingsEmpty(hearings: RecordPanelsInput['hearings']): boolean {
  if (hearings === null) return true
  return (
    hearings.hearings.length === 0 && hearings.decisions.length === 0 && hearings.trc.length === 0
  )
}

export function workPanels(input: RecordPanelsInput): Panel[] {
  const { view, records, board, hearings, notes } = input
  const hosted = input.hosted ?? new Set()
  const deadline = board === null ? null : meetingDeadline(view.clocks, board)
  return [
    {
      key: 'reviewers',
      empty: records.reviewers.length === 0 && records.boardAssignments.length === 0,
      node: (
        <ReviewersPanel
          key="reviewers"
          applicationId={view.id}
          reviewers={records.reviewers}
          zone={records.zone}
          choices={records.choices}
          canAssign={records.canAssign && mayAssignReviewers(view.stage)}
          required={reviewRequired(view)}
          assignElsewhere={hosted.has('assign_reviewer')}
          boards={{
            assignments: records.boardAssignments,
            choices: records.boardChoices,
            canManage: records.canAssign && mayAddToRecord(view.stage),
            zone: records.zone,
          }}
        />
      ),
    },
    {
      key: 'board',
      empty: false,
      node:
        board === null || !showsBoardPanel(input.pinned) ? null : (
          <BoardPanel
            key="board"
            data={board}
            hearings={hearings?.hearings.map((h) => h.text) ?? []}
            hosted={hosted}
            deadline={deadline}
            voteBlocked={hearingRequirementsUnmet(view)}
          />
        ),
    },
    {
      key: 'determinations',
      empty: false,
      node:
        input.determinations == null ? null : (
          <DeterminationsPanel key="determinations" data={input.determinations} />
        ),
    },
    {
      key: 'hearings',
      empty: hearingsEmpty(hearings),
      node: (
        <HearingsPanel
          key="hearings"
          data={hearings}
          deadline={deadline}
          scheduleElsewhere={boardSchedulesHearing(input)}
          decisionElsewhere={movesRecordDecision(input)}
        />
      ),
    },
    {
      key: 'completeness',
      empty: true,
      node: completenessApplies(view) ? (
        <CompletenessPanel
          key="completeness"
          view={view}
          formElsewhere={hosted.has('mark_complete')}
          canMarkComplete={records.canMarkComplete}
        />
      ) : null,
    },
    { key: 'clocks', empty: noDeadlines(view), node: <ClocksPanel key="clocks" view={view} /> },
    {
      key: 'decisionNotice',
      empty: false,
      node:
        view.decisionNotice == null ? null : (
          <DecisionNoticePanel
            key="decisionNotice"
            view={view}
            documents={records.noticeDocuments}
            phase={noticePhase(input.pinned)}
          />
        ),
    },
    {
      key: 'followUps',
      empty: false,
      node:
        input.followUps == null ? null : <FollowUpsPanel key="followUps" data={input.followUps} />,
    },
    {
      key: 'permitReview',
      empty: false,
      node:
        input.permitReview == null ? null : (
          <PermitReviewPanel key="permitReview" data={input.permitReview} />
        ),
    },
    {
      key: 'variance',
      empty: false,
      node: reliancePanelApplies(view.varianceValidity, view.reliance) ? (
        <ReliancePanel
          key="variance"
          applicationId={view.id}
          validity={view.varianceValidity}
          reliance={view.reliance}
          canLink={view.permissions.canOpenHearings}
        />
      ) : null,
    },
    {
      key: 'notes',
      empty: notes.notes.length === 0,
      node: (
        <NotesPanel
          key="notes"
          applicationId={view.id}
          notes={notes.notes}
          canAdd={notes.canAdd && mayAddToRecord(view.stage)}
          zone={records.zone}
        />
      ),
    },
    {
      key: 'activity',
      empty: notes.activity.length === 0,
      node: <ActivityPanel key="activity" entries={notes.activity} zone={records.zone} />,
    },
  ]
}
