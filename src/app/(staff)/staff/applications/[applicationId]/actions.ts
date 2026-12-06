'use server'

import { z } from 'zod'
import type { Db } from '@/db/client'
import { chooseSubstep } from '@/features/applications/chooseSubstep'
import { loadApplicationContext } from '@/features/applications/context'
import { decideStaffApplication } from '@/features/applications/staffDecision'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { boardOfApplication } from '@/features/boards/boardOf'
import { recordCodeEdition } from '@/features/building/codeEdition'
import { markComplete, markedCompleteMessage } from '@/features/building/completeness'
import { HELD_ISSUE_COPY } from '@/features/enforcement/holdCopy'
import { civilDate, inputField, optionalText, requiredText } from '@/features/input/schemas'
import { issueApplication } from '@/features/issuance/issueApplication'
import { transitionErrorOf } from '@/features/lifecycle/kinds/applicationErrors'
import { moveApplication as moveByPurpose } from '@/features/lifecycle/kinds/applicationMoves'
import { targetMove } from '@/features/lifecycle/kinds/targetPurpose'
import { staffDecidersFor } from '@/features/lifecycle/panel/moveDeciders'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { getObjectStore } from '@/features/storage/objectStore'
import { townToday } from '@/features/town/today'
import { type ActionResult, errorCopy } from '@/server/actionRunner'
import { refuseField, runStaffForm } from '@/server/formInput'
import { runStaffFormToday } from '@/server/formInputToday'
import { err, ok, type Result } from '@/types/result'
import {
  applicationIdField,
  blockedGateCopy,
  deciderField,
  denialReasonField,
  outcome,
  rowVersionField,
} from './actionInput'

const BOARD_DECISION_ONLY =
  'Record the board decision from its hearing; that sets the outcome and the state.'

const STEP_KEY = /^[a-z][a-z0-9_]{0,63}$/

function stepField() {
  return inputField((raw): Result<string, string> => {
    const value = typeof raw === 'string' ? raw.trim() : ''
    return STEP_KEY.test(value) ? ok(value) : err('Choose a step.')
  })
}

const TRANSITION_FORM = z.object({
  applicationId: applicationIdField(),
  to: stepField(),
  expectedRowVersion: rowVersionField(),
  reason: denialReasonField(),
  decidedBy: deciderField(),
})

const REASON_REQUIRED = 'Enter a reason for the denial of at least 10 characters.'

type TransitionForm = z.output<typeof TRANSITION_FORM>

const SUBSTEP_FORM = z.object({
  applicationId: applicationIdField(),
  substep: requiredText('a step', { max: 200 }),
  expectedRowVersion: rowVersionField(),
})

const CODE_EDITION_FORM = z.object({
  applicationId: applicationIdField(),
  election: optionalText('a code edition', { max: 100 }),
})

async function isBareBoardDecision(
  db: Db,
  actor: Actor,
  applicationId: string,
  to: string,
  signal: AbortSignal,
): Promise<boolean> {
  if (to !== 'decided' && to !== 'denied') return false
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return false
  const app = await loadApplicationContext(db, applicationId, signal)
  return app !== null && boardOfApplication(app) !== null
}

async function hasNoBoard(db: Db, applicationId: string, signal: AbortSignal): Promise<boolean> {
  const app = await loadApplicationContext(db, applicationId, signal)
  return app !== null && boardOfApplication(app) === null
}

async function unfitDecider(
  db: Db,
  applicationId: string,
  chosen: string | null,
  signal: AbortSignal,
): Promise<boolean> {
  if (chosen === null) return false
  const app = await loadApplicationContext(db, applicationId, signal)
  if (app === null || boardOfApplication(app) !== null) return false
  const decidedOn = await townToday(db, new Date(), signal)
  const deciders = await staffDecidersFor(db, app, decidedOn, signal)
  return !deciders.some((d) => d.userId === chosen)
}

const APPROVED_MESSAGE = 'Approved. The decision letter is attached.'
const DENIED_MESSAGE = 'Denied. The decision letter is attached.'

function movedMessage(to: string): string {
  return `Moved to ${to.replaceAll('_', ' ')}.`
}

async function moveApplication(db: Db, actor: Actor, input: TransitionForm, signal: AbortSignal) {
  const { applicationId, to, expectedRowVersion } = input
  if (to === 'issued') {
    const issued = await issueApplication(db, actor, { applicationId, expectedRowVersion }, signal)
    return { result: issued, message: movedMessage(to) }
  }
  if ((to === 'decided' || to === 'denied') && (await hasNoBoard(db, applicationId, signal))) {
    const decidedOn = await townToday(db, new Date(), signal)
    const decided = await decideStaffApplication(
      db,
      actor,
      {
        applicationId,
        outcome: to,
        expectedRowVersion,
        reason: input.reason,
        decidedOn,
        ...(input.decidedBy === null
          ? {}
          : { decidedBy: { kind: 'person', userId: input.decidedBy } as const }),
      },
      getObjectStore(),
      signal,
    )
    return { result: decided, message: to === 'denied' ? DENIED_MESSAGE : APPROVED_MESSAGE }
  }
  const target = to === 'closed' || to === 'withdrawn' ? targetMove(to) : null
  if (target === null) {
    const manages = await hasCapability(db, actor.userId, 'application.manage', signal)
    return { result: err(manages ? 'invalid_transition' : 'forbidden'), message: '' }
  }
  const moved = await db.transaction(async (tx) => {
    await lockClosuresShared(tx)
    const byPurpose = await moveByPurpose(
      tx,
      actor,
      { applicationId, ...target, expectedRowVersion },
      signal,
    )
    return byPurpose.ok ? byPurpose : err(transitionErrorOf(byPurpose.error))
  })
  return { result: moved, message: movedMessage(to) }
}

export async function transitionAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, TRANSITION_FORM, async ({ db, actor, signal }, input) => {
    const { applicationId, to } = input
    if (await isBareBoardDecision(db, actor, applicationId, to, signal)) {
      return { ok: false, error: BOARD_DECISION_ONLY }
    }
    if (
      (to === 'decided' || to === 'denied') &&
      (await unfitDecider(db, applicationId, input.decidedBy, signal))
    ) {
      return refuseField('decidedBy', 'Choose someone who can decide this step.')
    }
    const { result, message } = await moveApplication(db, actor, input, signal)
    if (result.ok) return { ok: true, message }
    if (result.error === 'parcel_held') return { ok: false, error: HELD_ISSUE_COPY }
    if (result.error === 'reason_required') return refuseField('reason', REASON_REQUIRED)
    if (typeof result.error === 'string') return { ok: false, error: errorCopy(result.error) }
    return { ok: false, error: blockedGateCopy(result.error.gateBlocked) }
  })
}

export async function setSubstepAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, SUBSTEP_FORM, async ({ db, actor, signal }, input) => {
    const result = await db.transaction((tx) => chooseSubstep(tx, actor, input, signal))
    if (!result.ok && result.error === 'invalid_substep') {
      return refuseField('substep', 'Choose a step from the list.')
    }
    return outcome(result, 'Step updated.')
  })
}

export async function markCompleteAction(formData: FormData): Promise<ActionResult> {
  return await runStaffFormToday(
    formData,
    (today) =>
      z.object({
        applicationId: applicationIdField(),
        completedDate: civilDate('the completed date', { latest: today }),
      }),
    async ({ db, actor, signal }, input) => {
      const marked = await markComplete(db, actor, input, signal)
      if (marked.ok) {
        return outcome(marked, await markedCompleteMessage(db, input.applicationId, signal))
      }
      const error = marked.error
      if (typeof error !== 'string') {
        return { ok: false, error: blockedGateCopy(error.gateBlocked) }
      }
      return outcome({ ok: false, error }, '', {
        before_receipt: 'completedDate',
        future_date: 'completedDate',
      })
    },
  )
}

export async function recordCodeEditionAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, CODE_EDITION_FORM, async ({ db, actor, signal }, input) => {
    const result = await recordCodeEdition(
      db,
      actor,
      {
        applicationId: input.applicationId,
        ...(input.election === null ? {} : { election: input.election }),
      },
      signal,
    )
    return outcome(result, 'Code edition recorded.', { election_not_allowed: 'election' })
  })
}
