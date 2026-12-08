import { eq } from 'drizzle-orm'
import { JOB_NAMES } from '@/constants/jobNames'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { isPastDue } from '@/features/clocks/clockDue'
import { emitCaseEvent } from '@/features/lifecycle/events/caseEvents'
import { moveApplication } from '@/features/lifecycle/kinds/applicationMoves'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { caseTypeSettings } from '@/features/lifecycle/runner/caseSwitches'
import { resolvePurpose } from '@/features/lifecycle/runner/resolvePurpose'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import { recordSystemEvent } from '@/features/records/recordEvents'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { hasUnresolvedReliance } from './unresolvedReliance'

const SYSTEM_ACTOR = { kind: 'system', job: JOB_NAMES.CLOCKS_DAILY } as const
const PERMIT_EXPIRED = 'permit_expired'
const EXPIRABLE_CATEGORIES: readonly string[] = ['decided', 'active']

async function moveTime(tx: Tx, today: CivilDate, signal: AbortSignal): Promise<Date> {
  const real = new Date()
  return (await townToday(tx, real, signal)) === today ? real : new Date(`${today}T17:00:00Z`)
}

export interface LapsedPermit {
  clockId: string
  applicationId: string
  recordsExpiry: boolean
}

export async function expirePinnedPermit(
  db: Tx,
  lapsed: LapsedPermit,
  today: CivilDate,
  signal: AbortSignal,
): Promise<Result<boolean, string>> {
  const ref = { kind: 'application', id: lapsed.applicationId } as const
  return await transactionResult<boolean, string>(db, async (tx) => {
    await lockClosuresShared(tx)
    const row = await lockCaseRow(tx, ref)
    const [live] = await tx.select().from(clocks).where(eq(clocks.id, lapsed.clockId)).for('update')
    if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) {
      return ok(false)
    }
    if (live?.status !== 'running' || !isPastDue(live.currentDue, today)) return ok(false)
    if (!EXPIRABLE_CATEGORIES.includes(row.stateCategory)) return ok(false)
    if (await hasUnresolvedReliance(tx, lapsed.applicationId)) return ok(false)
    const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
    const settings = await caseTypeSettings(tx, ref, signal)
    if (!resolvePurpose(lifecycle, row.state, 'expire', settings).ok) return ok(false)
    const now = await moveTime(tx, today, signal)
    const moved = await moveApplication(
      tx,
      SYSTEM_ACTOR,
      {
        applicationId: lapsed.applicationId,
        purpose: 'expire',
        expectedRowVersion: row.rowVersion,
        effectiveOn: today,
      },
      signal,
      now,
    )
    if (!moved.ok) return err(`${lapsed.applicationId}: ${JSON.stringify(moved.error)}`)
    await tx.update(clocks).set({ status: 'lapsed' }).where(eq(clocks.id, lapsed.clockId))
    if (lapsed.recordsExpiry) {
      await emitCaseEvent(tx, ref, PERMIT_EXPIRED, today, signal, { now })
      await recordSystemEvent(
        tx,
        { kind: PERMIT_EXPIRED, applicationId: lapsed.applicationId },
        today,
      )
    }
    return ok(true)
  })
}
