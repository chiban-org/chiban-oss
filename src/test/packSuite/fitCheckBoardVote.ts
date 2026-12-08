import type { Db } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { boardOfApplication } from '@/features/boards/boardOf'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { PanelDecider } from '@/features/lifecycle/panel/moveDeciders'
import { bindingById } from '@/features/slots/caseBindings'
import type { ActionResult } from '@/server/actionRunner'
import { boardIdOf, FIXTURE_MEMBER_NAMES } from '@/test/boardFixtures'
import { at16 } from '@/test/lifecycleFixtures'
import { postAction } from '@/test/panelForm'

export interface BoardVote {
  outcome: string
  for: number
  against: number
  board?: string
}

const signal = new AbortController().signal

const BOARD_OUTCOMES: ReadonlyMap<string, string> = new Map([
  ['grant', 'approved'],
  ['deny', 'denied'],
])

export const NO_MEETING = 'no_meeting_on_vote_date'

export function boardOutcome(outcome: string): string {
  return BOARD_OUTCOMES.get(outcome) ?? outcome
}

export function memberVoteLines(votesFor: number, votesAgainst: number): string {
  const lines = FIXTURE_MEMBER_NAMES.slice(0, votesFor + votesAgainst).map((name, i) =>
    i < votesFor ? `${name}: for` : `${name}: against`,
  )
  return lines.join('\n')
}

async function boardIdFor(
  db: Db,
  ref: CaseRef,
  vote: BoardVote,
  deciders: readonly PanelDecider[],
): Promise<string | null> {
  if (vote.board !== undefined) return await boardIdOf(db, vote.board)
  const slot = deciders.find((d) => d.kind === 'slot')
  if (slot?.kind === 'slot') return (await bindingById(db, slot.bindingId))?.boardId ?? null
  const app = await loadApplicationContext(db, ref.id, signal)
  const kind = app === null ? null : boardOfApplication(app)
  return kind === null ? null : await boardIdOf(db, kind)
}

async function meetingOn(db: Db, boardId: string, on: string): Promise<string | null> {
  const rows = await db.query.boardMeetings.findMany({
    where: (m, { and, eq }) =>
      and(eq(m.boardId, boardId), eq(m.meetingDate, on), eq(m.status, 'scheduled')),
  })
  return rows[0]?.id ?? null
}

export async function postBoardVote(
  db: Db,
  actor: Actor,
  decision: { ref: CaseRef; vote: BoardVote; deciders: readonly PanelDecider[]; on: string },
): Promise<ActionResult | typeof NO_MEETING> {
  const { ref, vote, deciders, on } = decision
  const boardId = await boardIdFor(db, ref, vote, deciders)
  const meetingId = boardId === null ? null : await meetingOn(db, boardId, on)
  if (meetingId === null) return NO_MEETING
  const outcome = boardOutcome(vote.outcome)
  const { recordDecisionWithoutHearingAction } = await import(
    '@/app/(staff)/staff/boards/hearings/decisionActions'
  )
  return await postAction(
    db,
    actor,
    recordDecisionWithoutHearingAction,
    {
      applicationId: ref.id,
      meetingId,
      votedOn: on,
      outcome,
      motion: `Move to ${outcome.replaceAll('_', ' ')}.`,
      votes: memberVoteLines(vote.for, vote.against),
      findings: 'The application meets each criterion of the act.',
    },
    at16(on),
  )
}
