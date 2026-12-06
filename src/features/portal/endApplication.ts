import type { Db } from '@/db/client'
import { isProjectParty } from '@/features/access/queries'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import type { CoreState } from '@/features/applications/states'
import { type TransitionError, transitionApplication } from '@/features/applications/transition'
import type { Actor } from '@/features/auth/actor'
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

export const ENDABLE_FROM: Record<Ending, readonly string[]> = {
  withdraw: ['submitted', 'under_review'],
  delete_draft: ['draft'],
}

export async function applicantMayWithdraw(
  db: Db,
  app: ApplicationContext,
  signal: AbortSignal,
): Promise<boolean> {
  if (!isRunnerCase(app)) return ENDABLE_FROM.withdraw.includes(app.state)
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
  if (!ENDABLE_FROM[input.ending].includes(app.state)) return err('invalid_transition')
  const moved = await db.transaction(async (tx) => {
    await lockClosuresShared(tx)
    return await transitionApplication(
      tx,
      actor,
      {
        applicationId: input.applicationId,
        to: 'withdrawn',
        expectedRowVersion: input.expectedRowVersion,
      },
      signal,
    )
  })
  return moved.ok ? ok(undefined) : err(moved.error)
}
