import type { Db, DbOrTx, Tx } from '@/db/client'
import { transactionResult } from '@/db/transactionResult'
import {
  type AppealInput,
  type FilingError,
  type ResolveError,
  recordOnAppealCase,
  resolveOnAppealCase,
} from '@/features/appeals/issuanceAppeal'
import { acceptsAppealOnCases } from '@/features/appeals/permitAcceptance'
import type { ApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import {
  classificationOfApplication,
  mayRecordAppealOn,
} from '@/features/authz/classificationScope'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { isAfterTownToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, type Result } from '@/types/result'

async function mayRecordAppeal(
  db: Db,
  actor: Actor,
  applicationId: string,
  signal: AbortSignal,
): Promise<boolean> {
  const classification = await classificationOfApplication(db, applicationId, signal)
  return await mayRecordAppealOn(db, actor, classification, signal)
}

export async function recordAppeal(
  db: Db,
  actor: Actor,
  input: AppealInput,
  signal: AbortSignal,
  { now = new Date() }: { now?: Date } = {},
): Promise<Result<void, 'forbidden' | FilingError | 'future_date'>> {
  signal.throwIfAborted()
  if (!(await mayRecordAppeal(db, actor, input.applicationId, signal))) return err('forbidden')
  if (await isAfterTownToday(db, input.filedOn, now, signal)) return err('future_date')
  return await transactionResult(db, async (tx) => {
    await lockClosuresShared(tx)
    return await recordAppealAuthorizedByCaller(tx, actor, input, signal, now)
  })
}

export async function acceptsIssuanceAppeal(
  tx: DbOrTx,
  app: Pick<ApplicationContext, 'id' | 'stateCategory'>,
  signal: AbortSignal,
): Promise<boolean> {
  signal.throwIfAborted()
  return await acceptsAppealOnCases(tx, app)
}

export async function recordAppealAuthorizedByCaller(
  tx: Tx,
  actor: Actor,
  input: AppealInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, FilingError>> {
  signal.throwIfAborted()
  return await recordOnAppealCase(tx, actor, input, { signal, now })
}

export async function resolveAppeal(
  db: Db,
  actor: Actor,
  input: {
    applicationId: string
    resolvedOn: CivilDate
    outcome: 'permit_upheld' | 'permit_revoked'
  },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, ResolveError>> {
  signal.throwIfAborted()
  if (!(await mayRecordAppeal(db, actor, input.applicationId, signal))) return err('forbidden')
  if (await isAfterTownToday(db, input.resolvedOn, now, signal)) return err('future_date')
  return await transactionResult<void, ResolveError>(db, async (tx) => {
    await lockClosuresShared(tx)
    return await resolveOnAppealCase(tx, actor, input, { signal, now })
  })
}
