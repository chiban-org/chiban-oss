import { decideStaffApplication, MIN_DENIAL_REASON } from '@/features/applications/staffDecision'
import { HELD_ISSUE_COPY } from '@/features/enforcement/holdCopy'
import { issueApplication } from '@/features/issuance/issueApplication'
import type { OwnedMove } from '@/features/lifecycle/panel/moveOwners'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import { getObjectStore } from '@/features/storage/objectStore'
import { type ActionContext, type ActionResult, errorCopy } from '@/server/actionRunner'
import { refuseField } from '@/server/formInput'
import type { CivilDate } from '@/types/civilDate'
import { blockedGateCopy } from './actionInput'

export const BOARD_VOTE_ONLY =
  'Record the completeness vote from the board panel. It checks the meeting and keeps the vote.'
const REASON_REQUIRED = 'Enter a reason for the denial of at least 10 characters.'

export interface OwnedAttempt {
  owner: OwnedMove
  applicationId: string
  expectedRowVersion: number
  effectiveOn: CivilDate
  note: string
  decidedBy: DeciderRef | undefined
  reasons: () => Promise<readonly string[]>
}

type OwnedError = string | { gateBlocked: Parameters<typeof blockedGateCopy>[0] }

async function failure(error: OwnedError, attempt: OwnedAttempt): Promise<ActionResult> {
  if (error === 'reason_required') return refuseField('note', REASON_REQUIRED)
  if (error === 'parcel_held') return { ok: false, error: HELD_ISSUE_COPY }
  if (typeof error === 'string') return { ok: false, error: errorCopy(error) }
  const reasons = await attempt.reasons()
  return {
    ok: false,
    error: reasons.length > 0 ? reasons.join(' ') : blockedGateCopy(error.gateBlocked),
  }
}

async function decideByStaff(ctx: ActionContext, attempt: OwnedAttempt): Promise<ActionResult> {
  const denied = attempt.owner === 'staff_denial'
  const reason = attempt.note.trim()
  if (denied && reason.length < MIN_DENIAL_REASON) return refuseField('note', REASON_REQUIRED)
  const decided = await decideStaffApplication(
    ctx.db,
    ctx.actor,
    {
      applicationId: attempt.applicationId,
      outcome: denied ? 'denied' : 'decided',
      reason: denied ? reason : null,
      decidedOn: attempt.effectiveOn,
      effectiveOn: attempt.effectiveOn,
      expectedRowVersion: attempt.expectedRowVersion,
      ...(attempt.decidedBy === undefined ? {} : { decidedBy: attempt.decidedBy }),
    },
    getObjectStore(),
    ctx.signal,
  )
  if (!decided.ok) return await failure(decided.error, attempt)
  return {
    ok: true,
    message: denied
      ? 'Denied. The decision letter is attached.'
      : 'Approved. The decision letter is attached.',
  }
}

export async function recordOwnedMove(
  ctx: ActionContext,
  attempt: OwnedAttempt,
  now: Date,
): Promise<ActionResult> {
  if (attempt.owner === 'board_acceptance') return { ok: false, error: BOARD_VOTE_ONLY }
  if (attempt.owner === 'staff_denial' || attempt.owner === 'staff_approval') {
    return await decideByStaff(ctx, attempt)
  }
  const issued = await issueApplication(
    ctx.db,
    ctx.actor,
    {
      applicationId: attempt.applicationId,
      expectedRowVersion: attempt.expectedRowVersion,
      effectiveOn: attempt.effectiveOn,
      ...(attempt.decidedBy === undefined ? {} : { decidedBy: attempt.decidedBy }),
    },
    ctx.signal,
    { now },
  )
  return issued.ok
    ? { ok: true, message: 'Issued. The permit is attached.' }
    : await failure(issued.error, attempt)
}
