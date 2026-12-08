import { eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Db, Tx } from '@/db/client'
import { enforcementCases } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { lockCase } from '@/features/enforcement/cases'
import { civilActionPayload } from '@/features/enforcement/civilActionMoves'
import { type CureMoveError, recordCureMove } from '@/features/enforcement/cureCaseMove'
import { cureStatus } from '@/features/enforcement/cureNotices'
import { cureRuleByKey } from '@/features/enforcement/cureRules'
import { holdsEnabled } from '@/features/enforcement/holdReads'
import { stayFor } from '@/features/enforcement/stay'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { civilDateSchema } from '@/features/packs/schema'
import { CIVIL_ACTION_FILED } from '@/features/packs/schema/civilActionFilingIssues'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

type Remedy = 'developmentHold' | 'civilAction'

export { civilActionsOf } from '@/features/enforcement/civilActionMoves'
export type RemedyError = 'not_found' | 'remedy_not_available' | 'cure_not_lapsed' | 'stayed'

export async function lockedRemedyOpen(
  tx: Tx,
  input: { caseId: string; remedy: Remedy; on: CivilDate },
  signal: AbortSignal,
): Promise<Result<typeof enforcementCases.$inferSelect, RemedyError | 'no_parcel'>> {
  const { caseId, remedy, on } = input
  await lockCase(tx, caseId)
  const [row] = await tx.select().from(enforcementCases).where(eq(enforcementCases.id, caseId))
  if (row === undefined) return err('not_found')
  if (remedy === 'developmentHold' && row.parcelId === null) return err('no_parcel')
  const rule = cureRuleByKey(row.cureRuleKey)
  const offered =
    remedy === 'developmentHold'
      ? rule?.remedies.developmentHold === true && holdsEnabled()
      : rule?.remedies.civilAction === true
  if (!offered) return err('remedy_not_available')
  const status = await cureStatus(tx, caseId, on, signal)
  if (!status.lapsedUncorrected) return err('cure_not_lapsed')
  return (await stayFor(tx, caseId, on, signal)).stayed ? err('stayed') : ok(row)
}

type CivilActionError = 'forbidden' | 'invalid' | RemedyError | CureMoveError

const CivilActionSchema = z.object({
  caseId: z.string().uuid(),
  filedOn: civilDateSchema,
  court: z.string().trim().min(1).max(200),
  docket: z.string().trim().min(1).max(100).nullable(),
})

export async function recordCivilAction(
  db: Db,
  actor: Actor,
  input: { caseId: string; filedOn: CivilDate; court: string; docket: string | null },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ civilActionId: string }, CivilActionError>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'enforcement.manage', signal)
  if (!allowed.ok) return err('forbidden')
  const parsed = CivilActionSchema.safeParse(input)
  if (!parsed.success) return err('invalid')
  const value = parsed.data
  return await transactionResult<{ civilActionId: string }, CivilActionError>(db, async (tx) => {
    await lockClosuresShared(tx)
    const open = await lockedRemedyOpen(
      tx,
      { caseId: value.caseId, remedy: 'civilAction', on: value.filedOn },
      signal,
    )
    if (!open.ok) return err(open.error === 'no_parcel' ? 'not_found' : open.error)
    const moved = await recordCureMove(
      tx,
      actor,
      {
        caseId: value.caseId,
        purpose: 'file_civil_action',
        on: value.filedOn,
        outcome: CIVIL_ACTION_FILED,
        payload: civilActionPayload(value.court, value.docket),
      },
      { now, signal },
    )
    if (!moved.ok) return err(moved.error)
    const civilActionId = moved.value
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.civil_action_recorded',
        entityType: 'enforcement_case',
        entityId: value.caseId,
        after: { civilActionId, filedOn: value.filedOn, court: value.court },
      },
      signal,
    )
    return ok({ civilActionId })
  })
}
