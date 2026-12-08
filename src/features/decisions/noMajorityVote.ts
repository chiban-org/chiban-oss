import { eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { applications } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { boardOfApplication } from '@/features/boards/boardOf'
import { legislativeBoardOf } from '@/features/boards/legislativeBoard'
import { ballotProblem } from '@/features/decisions/decisionInputProblems'
import { decisionMovePayload } from '@/features/decisions/decisionMovePayload'
import { resolveVenue } from '@/features/decisions/decisionVenue'
import { meetingDecider } from '@/features/decisions/meetingDecider'
import type { DecisionError, RecordDecisionInput } from '@/features/decisions/recordDecision'
import { decideVote } from '@/features/decisions/voteParamChecks'
import { moveApplication } from '@/features/lifecycle/kinds/applicationMoves'
import { NO_MAJORITY_OUTCOME } from '@/features/lifecycle/steps/bodyVoteParams'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { isAfterTownToday } from '@/features/town/today'
import { err, ok, type Result } from '@/types/result'

export type NoMajorityInput = Omit<RecordDecisionInput, 'outcome'>

export async function recordNoMajority(
  db: Db,
  actor: Actor,
  input: NoMajorityInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, DecisionError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  if (await isAfterTownToday(db, input.votedOn, now, signal)) return err('future_date')
  return await transactionResult<void, DecisionError>(db, async (tx) => {
    await lockClosuresShared(tx)
    await tx
      .select({ id: applications.id })
      .from(applications)
      .where(eq(applications.id, input.applicationId))
      .for('update')
    const app = await loadApplicationContext(tx, input.applicationId, signal)
    if (app === null) return err('not_found')
    if (legislativeBoardOf(app) !== null) return err('legislative_body_decides')
    const venue = await resolveVenue(tx, app, input)
    if (!venue.ok) return err(venue.error)
    const { hearingId, meetingId, boardId } = venue.value
    const problem = await ballotProblem(
      tx,
      boardOfApplication(app) === null ? null : boardId,
      input,
    )
    if (problem !== null) return err(problem)
    const decidedBy = await meetingDecider(tx, app, boardId, {
      votedOn: input.votedOn,
      outcome: NO_MAJORITY_OUTCOME,
    })
    const vote = await decideVote(
      tx,
      {
        applicationId: app.id,
        outcome: NO_MAJORITY_OUTCOME,
        votedOn: input.votedOn,
        boardId,
        decidedBy,
        payload: decisionMovePayload(input, { hearingId, meetingId }),
        members: input.votes.members,
        now,
      },
      signal,
    )
    if (vote.refusal !== null) return err(vote.refusal)
    const moved = await moveApplication(
      tx,
      actor,
      {
        applicationId: app.id,
        purpose: 'decide',
        outcome: NO_MAJORITY_OUTCOME,
        payload: vote.payload,
        ...(decidedBy === undefined ? {} : { decidedBy }),
        expectedRowVersion: app.rowVersion,
        effectiveOn: input.votedOn,
      },
      signal,
      now,
    )
    return moved.ok ? ok(undefined) : err(await vote.decisionError(moved.error))
  })
}
