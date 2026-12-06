import { and, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { clockAdjustments, clocks } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { MoveError, MoveRecord } from '@/features/lifecycle/runner/types'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { type LifecycleWorld, moveBy } from '@/test/lifecycleFixtures'
import type { Result } from '@/types/result'

export interface HookSteps {
  moveOn(ref: CaseRef, key: string, date: string, now?: Date): Promise<MoveRecord>
  tryMove(
    ref: CaseRef,
    key: string,
    date: string,
    now?: Date,
  ): Promise<Result<MoveRecord, MoveError>>
  clockOf(ref: CaseRef, ruleKey: string): Promise<{ status: string; currentDue: string } | null>
  adjustmentsOf(ref: CaseRef, ruleKey: string): Promise<{ kind: string; days: number | null }[]>
}

export function hookSteps(db: Db, world: LifecycleWorld): HookSteps {
  const tryMove = async (ref: CaseRef, key: string, date: string, now?: Date) =>
    await moveBy(
      db,
      world,
      { recordedBy: world.staff, ...(now === undefined ? {} : { now }) },
      { ref, transitionKey: key, payload: {}, effectiveOn: date },
    )
  return {
    tryMove,
    async moveOn(ref, key, date, now) {
      const result = await tryMove(ref, key, date, now)
      if (!result.ok) {
        throw new AppError(ErrorIds.DB_INVARIANT, `move ${key} refused: ${result.error}`)
      }
      return result.value
    },
    async clockOf(ref, ruleKey) {
      const row = (await clocksForCase(db, ref)).filter((c) => c.ruleKey === ruleKey).at(-1)
      return row === undefined ? null : { status: row.status, currentDue: row.currentDue }
    },
    async adjustmentsOf(ref, ruleKey) {
      return await db
        .select({ kind: clockAdjustments.kind, days: clockAdjustments.days })
        .from(clockAdjustments)
        .innerJoin(clocks, eq(clocks.id, clockAdjustments.clockId))
        .where(and(eq(clocks.caseId, ref.id), eq(clocks.ruleKey, ruleKey)))
    },
  }
}
