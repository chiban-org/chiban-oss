import type { Db } from '@/db/client'
import { isProjectParty } from '@/features/access/queries'
import {
  type ApplicationStage,
  isUnderReview,
  stageOf,
} from '@/features/applications/applicationStage'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import { discardDraft } from '@/features/applications/discardDraft'
import type { Actor } from '@/features/auth/actor'
import type { TransitionError } from '@/features/lifecycle/kinds/applicationErrors'
import { caseTypeSettings } from '@/features/lifecycle/runner/caseSwitches'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import {
  applicantWithdrawal,
  isRunnerCase,
  withdrawRunnerCase,
} from '@/features/portal/endRunnerCase'
import { err, ok, type Result } from '@/types/result'

export type Ending = 'withdraw' | 'delete_draft'

export const ENDING_ROLES = {
  withdraw: ['applicant', 'owner', 'agent', 'contractor'],
  delete_draft: ['applicant', 'owner', 'agent'],
} as const satisfies Record<Ending, readonly string[]>

export function mayEndFrom(ending: Ending, stage: ApplicationStage): boolean {
  return ending === 'delete_draft' ? stage.draft : isUnderReview(stage)
}

export async function applicantMayWithdraw(
  db: Db,
  app: ApplicationContext,
  signal: AbortSignal,
): Promise<boolean> {
  if (!isRunnerCase(app)) return mayEndFrom('withdraw', stageOf({ ...app, state: app.stateKey }))
  const settings = await caseTypeSettings(db, { kind: 'application', id: app.id }, signal)
  return applicantWithdrawal(app, settings) !== null
}

export type EndError = 'not_found' | 'forbidden' | 'invalid_transition' | TransitionError

export async function endApplication(
  db: Db,
  actor: Actor,
  input: { applicationId: string; expectedRowVersion: number; ending: Ending; now?: Date },
  signal: AbortSignal,
): Promise<Result<void, EndError>> {
  const app = await loadApplicationContext(db, input.applicationId, signal)
  if (app === null) return err('not_found')
  if (!(await isProjectParty(db, actor, app.projectId, [...ENDING_ROLES[input.ending]], signal))) {
    return err('forbidden')
  }
  if (input.ending === 'withdraw' && isRunnerCase(app)) {
    return await withdrawRunnerCase(
      db,
      actor,
      { app, expectedRowVersion: input.expectedRowVersion, now: input.now ?? new Date() },
      signal,
    )
  }
  if (!mayEndFrom(input.ending, stageOf({ ...app, state: app.stateKey }))) {
    return err('invalid_transition')
  }
  const moved = await db.transaction(async (tx) => {
    await lockClosuresShared(tx)
    return await discardDraft(
      tx,
      actor,
      { applicationId: input.applicationId, expectedRowVersion: input.expectedRowVersion },
      signal,
      input.now,
    )
  })
  return moved.ok ? ok(undefined) : err(moved.error)
}
