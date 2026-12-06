import { and, eq, inArray } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db, Tx } from '@/db/client'
import { acceptanceSchedules, applications, clocks, completenessVotes } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { loadApplicationContext } from '@/features/applications/context'
import { setSubstep } from '@/features/applications/transition'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { boardAcceptanceStep } from '@/features/boards/acceptanceStep'
import { boardBehaviour } from '@/features/boards/boardFunctions'
import { boardOfApplication, declaresSubstep } from '@/features/boards/boardOf'
import { getBoardSettings } from '@/features/boards/boardSettings'
import { getMeeting } from '@/features/boards/meetings'
import { boardForKind } from '@/features/boards/townBoards'
import { factsWithDeterminations } from '@/features/clocks/derivedFacts'
import { applyHearingHeldBeforeAcceptance } from '@/features/clocks/heldHearingAtAcceptance'
import {
  createClock,
  markClockMet,
  resolveClockLength,
  startClocksFor,
} from '@/features/clocks/startClocks'
import { effectiveBindings } from '@/features/config/bindings'
import type { GateResult } from '@/features/gates/evaluateGates'
import { isFiledIntake } from '@/features/lifecycle/applicationStanding'
import {
  type ApplicationMoveError,
  moveApplication,
} from '@/features/lifecycle/kinds/applicationMoves'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { packRoles } from '@/features/packs/roles'
import type { BoardKind } from '@/features/packs/schema'
import { isAfterTownToday } from '@/features/town/today'
import { addDays, type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type VoteError =
  | 'forbidden'
  | 'not_found'
  | 'wrong_board'
  | 'meeting_not_set'
  | 'meeting_cancelled'
  | 'before_meeting'
  | 'reason_required'
  | 'not_submitted'
  | 'invalid_state'
  | 'future_date'
  | 'acceptance_by_staff'
  | { noBoard: BoardKind }
  | { gateBlocked: GateResult[] }

async function checkVoteMeeting(
  tx: Tx,
  applicationId: string,
  boardKind: BoardKind,
  meetingId: string,
  votedOn: CivilDate,
  signal: AbortSignal,
): Promise<Result<NonNullable<Awaited<ReturnType<typeof getMeeting>>>, VoteError>> {
  const meeting = await getMeeting(tx, meetingId, signal)
  if (meeting === null) return err('not_found')
  if (meeting.boardKind !== boardKind) return err('wrong_board')
  if (meeting.status === 'cancelled') return err('meeting_cancelled')
  const [scheduled] = await tx
    .select({ meetingId: acceptanceSchedules.meetingId })
    .from(acceptanceSchedules)
    .where(eq(acceptanceSchedules.applicationId, applicationId))
  if (scheduled?.meetingId !== meeting.id) return err('meeting_not_set')
  return compareCivil(votedOn, meeting.meetingDate as CivilDate) < 0
    ? err('before_meeting')
    : ok(meeting)
}

async function votingBoardKind(
  tx: Tx,
  app: NonNullable<Awaited<ReturnType<typeof loadApplicationContext>>>,
  signal: AbortSignal,
): Promise<Result<BoardKind, VoteError>> {
  const boardKind = boardOfApplication(app)
  if (boardKind === null) return err('wrong_board')
  if ((await boardForKind(tx, boardKind, signal)) === null) return err({ noBoard: boardKind })
  return ok(boardKind)
}

function voteErrorFrom(error: ApplicationMoveError): VoteError {
  if (typeof error !== 'string') return error
  if (error === 'forbidden' || error === 'not_found') return error
  return 'invalid_state'
}

const ACCEPTANCE_MOTION = 'Accept the application as complete.'

export function incompleteVoteDenies(): boolean {
  const key = packRoles().rules.filingLead
  if (key === null) return false
  const rule = loadPack().rules.find((r) => r.key === key)
  return rule?.kind === 'clock' && rule.consequence.kind === 'not_accepted_at_meeting'
}

async function moveOnVote(
  tx: Tx,
  actor: Actor,
  vote: {
    app: NonNullable<Awaited<ReturnType<typeof loadApplicationContext>>>
    outcome: 'accepted' | 'not_accepted'
    votedOn: CivilDate
    boardId: string
  },
  run: { signal: AbortSignal; now: Date },
): Promise<Result<number, VoteError>> {
  const { app } = vote
  if (vote.outcome === 'not_accepted' && !incompleteVoteDenies()) return ok(app.rowVersion)
  const moved = await moveApplication(
    tx,
    actor,
    vote.outcome === 'accepted'
      ? {
          applicationId: app.id,
          purpose: 'accept',
          coreTarget: 'under_review',
          outcome: 'accepted',
          payload: { motion: ACCEPTANCE_MOTION },
          decidedBy: { kind: 'body', boardId: vote.boardId },
          expectedRowVersion: app.rowVersion,
          effectiveOn: vote.votedOn,
        }
      : {
          applicationId: app.id,
          purpose: 'refuse',
          coreTarget: 'denied',
          expectedRowVersion: app.rowVersion,
          effectiveOn: vote.votedOn,
          decidedBy: { kind: 'body', boardId: vote.boardId },
          closureReason: 'not_accepted_incomplete',
        },
    run.signal,
    run.now,
  )
  return moved.ok ? ok(moved.value.rowVersion) : err(voteErrorFrom(moved.error))
}

async function startAcceptedClocks(
  tx: Tx,
  app: { id: string; lifecycleKey: string | null },
  votedOn: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  if (app.lifecycleKey === null) {
    await startClocksFor(tx, app.id, 'application_accepted', votedOn, signal)
  }
}

export async function recordCompletenessVote(
  db: Db,
  actor: Actor,
  input: {
    applicationId: string
    meetingId: string
    votedOn: CivilDate
    outcome: 'accepted' | 'not_accepted'
    reason?: string
  },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, VoteError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  const reason = input.reason?.trim() ?? ''
  if (input.outcome === 'not_accepted' && reason === '') return err('reason_required')
  if (await isAfterTownToday(db, input.votedOn, now, signal)) return err('future_date')
  return await transactionResult<void, VoteError>(db, async (tx) => {
    await lockClosuresShared(tx)
    await tx
      .select({ id: applications.id })
      .from(applications)
      .where(eq(applications.id, input.applicationId))
      .for('update')
    const app = await loadApplicationContext(tx, input.applicationId, signal)
    if (app === null) return err('not_found')
    const seated = await votingBoardKind(tx, app, signal)
    if (!seated.ok) return seated
    if (boardAcceptanceStep(app) === 'staff') return err('acceptance_by_staff')
    const boardKind = seated.value
    if (!isFiledIntake(app)) return err('not_submitted')
    const checked = await checkVoteMeeting(
      tx,
      app.id,
      boardKind,
      input.meetingId,
      input.votedOn,
      signal,
    )
    if (!checked.ok) return checked
    const meeting = checked.value
    const { rules } = packRoles()
    await markClockMet(tx, app.id, rules.planningCompleteness, input.votedOn, signal)
    if (!boardBehaviour(boardKind).acceptanceBeforeHearing)
      await markClockMet(tx, app.id, rules.appealsHearing, input.votedOn, signal)
    const moved = await moveOnVote(
      tx,
      actor,
      { app, outcome: input.outcome, votedOn: input.votedOn, boardId: meeting.boardId },
      { signal, now },
    )
    if (!moved.ok) return moved
    await tx.insert(completenessVotes).values({
      applicationId: app.id,
      meetingId: meeting.id,
      votedOn: input.votedOn,
      outcome: input.outcome,
      reason: reason === '' ? null : reason,
      recordedBy: actor.userId,
    })
    if (input.outcome === 'accepted') {
      await tx
        .update(applications)
        .set({ completedDate: input.votedOn })
        .where(eq(applications.id, app.id))
      if (declaresSubstep(app, 'under_review', 'hearing')) {
        const stepped = await setSubstep(
          tx,
          actor,
          { applicationId: app.id, substep: 'hearing', expectedRowVersion: moved.value },
          signal,
        )
        if (!stepped.ok) return err('invalid_state')
      }
      await startAcceptedClocks(tx, app, input.votedOn, signal)
      await applyHearingHeldBeforeAcceptance(tx, app.id, signal)
    }
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: `board.completeness.${input.outcome}`,
        entityType: 'application',
        entityId: app.id,
        after: {
          meetingId: meeting.id,
          votedOn: input.votedOn,
          reason: reason === '' ? null : reason,
        },
      },
      signal,
    )
    return ok(undefined)
  })
}
