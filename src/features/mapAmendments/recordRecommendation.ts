import { eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import {
  clocks,
  type DecisionCondition,
  type DecisionVotes,
  mapAmendmentRecommendations,
} from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { startClocksFor } from '@/features/clocks/startClocks'
import { isAfterTownToday, townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import {
  applyRecommendationClocks,
  commissionClocksOf,
  openCommissionClocks,
} from './recommendationClocks'
import {
  hasForwardedRecommendation,
  hasTieRecommendation,
  lockMapAmendment,
  moveSubstep,
  tiedAfter,
} from './recommendationRows'
import type { PlanFinding, RecordedResult } from './recommendationTypes'
import { resolveRecommendationVenue } from './recommendationVenue'

export interface RecommendationInput {
  applicationId: string
  result: RecordedResult
  hearingId: string
  meetingId?: string
  votedOn: CivilDate
  conditions: DecisionCondition[]
  findings: string
  planFinding: PlanFinding | null
  evidenceSummary: string
  votes: DecisionVotes
}

export type RecommendationError =
  | 'forbidden'
  | 'not_found'
  | 'not_a_map_amendment'
  | 'invalid_state'
  | 'hearing_not_held'
  | 'before_meeting'
  | 'future_date'
  | 'after_commission_deadline'
  | 'already_recommended'
  | 'votes_tied'
  | 'votes_not_tied'
  | 'motion_failed'
  | 'vote_not_at_meeting'
  | 'before_tie'
  | 'conditions_mismatch'
  | 'plan_finding_required'
  | 'evidence_summary_required'
  | 'findings_required'
  | 'clock_not_lapsed'
  | 'clock_waived'

function inputProblem(input: RecommendationInput): RecommendationError | null {
  const conditioned = input.result === 'approve_with_conditions'
  if (conditioned !== input.conditions.length > 0) return 'conditions_mismatch'
  if (input.result === 'tie') {
    return input.votes.for === input.votes.against ? null : 'votes_not_tied'
  }
  if (input.result !== 'disapprove' && input.planFinding === null) return 'plan_finding_required'
  if (input.evidenceSummary.trim() === '') return 'evidence_summary_required'
  if (input.findings.trim() === '') return 'findings_required'
  if (input.votes.for === input.votes.against) return 'votes_tied'
  return input.votes.for > input.votes.against ? null : 'motion_failed'
}

export async function recordRecommendation(
  db: Db,
  actor: Actor,
  input: RecommendationInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ recommendationId: string }, RecommendationError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  if (await isAfterTownToday(db, input.votedOn, now, signal)) return err('future_date')
  return await transactionResult<{ recommendationId: string }, RecommendationError>(
    db,
    async (tx) => {
      const locked = await lockMapAmendment(tx, input.applicationId, signal)
      if (!locked.ok) return locked
      const app = locked.value
      if (await hasForwardedRecommendation(tx, app.id)) return err('already_recommended')
      const venue = await resolveRecommendationVenue(tx, app, input, signal)
      if (!venue.ok) return err(venue.error === 'not_found' ? 'hearing_not_held' : venue.error)
      const problem = inputProblem(input)
      if (problem !== null) return err(problem)
      if (await tiedAfter(tx, app.id, input.votedOn)) return err('before_tie')
      const open = await openCommissionClocks(tx, app.id)
      if (open.some((c) => input.votedOn > c.currentDue)) return err('after_commission_deadline')
      const tie = input.result === 'tie'
      const [row] = await tx
        .insert(mapAmendmentRecommendations)
        .values({
          applicationId: app.id,
          result: input.result,
          hearingId: venue.value.hearingId,
          meetingId: venue.value.meetingId,
          votedOn: input.votedOn,
          conditions: input.conditions,
          findings: input.findings.trim(),
          planFinding: input.planFinding,
          evidenceSummary: input.evidenceSummary.trim(),
          votes: input.votes,
          recordedBy: actor.userId,
        })
        .returning({ id: mapAmendmentRecommendations.id })
      await applyRecommendationClocks(
        tx,
        { applicationId: app.id, votedOn: input.votedOn, tie },
        signal,
      )
      const stepped = await moveSubstep(tx, actor, app, tie ? 'tie' : 'recommended', signal)
      if (!stepped.ok) return stepped
      await writeAudit(
        tx,
        {
          actor: { kind: 'user', userId: actor.userId },
          action: 'map_amendment.recommendation',
          entityType: 'application',
          entityId: app.id,
          after: { result: input.result, votedOn: input.votedOn },
        },
        signal,
      )
      return ok({ recommendationId: row?.id ?? '' })
    },
  )
}

export async function recordForwardWithoutRecommendation(
  db: Db,
  actor: Actor,
  input: { applicationId: string },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ recommendationId: string }, RecommendationError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  return await transactionResult<{ recommendationId: string }, RecommendationError>(
    db,
    async (tx) => {
      const locked = await lockMapAmendment(tx, input.applicationId, signal)
      if (!locked.ok) return locked
      const app = locked.value
      if (await hasForwardedRecommendation(tx, app.id)) return err('already_recommended')
      const pending = await commissionClocksOf(tx, app.id, ['running', 'overdue', 'stopped'])
      const open = pending.find((c) => c.status !== 'stopped')
      if (open === undefined) return err(pending.length > 0 ? 'clock_waived' : 'clock_not_lapsed')
      const lapsedOn = open.currentDue as CivilDate
      if ((await townToday(tx, now, signal)) <= lapsedOn) return err('clock_not_lapsed')
      await tx.update(clocks).set({ status: 'lapsed' }).where(eq(clocks.id, open.id))
      const [row] = await tx
        .insert(mapAmendmentRecommendations)
        .values({
          applicationId: app.id,
          result: 'none',
          noneReason: (await hasTieRecommendation(tx, app.id)) ? 'tie_unbroken' : 'lapsed',
          votedOn: lapsedOn,
          recordedBy: actor.userId,
        })
        .returning({ id: mapAmendmentRecommendations.id })
      await startClocksFor(tx, app.id, 'recommendation_made', lapsedOn, signal)
      const stepped = await moveSubstep(tx, actor, app, 'recommended', signal)
      if (!stepped.ok) return stepped
      await writeAudit(
        tx,
        {
          actor: { kind: 'user', userId: actor.userId },
          action: 'map_amendment.forward_without_recommendation',
          entityType: 'application',
          entityId: app.id,
          after: { votedOn: lapsedOn },
        },
        signal,
      )
      return ok({ recommendationId: row?.id ?? '' })
    },
  )
}
