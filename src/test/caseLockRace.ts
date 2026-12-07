import type { Db } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { skipLockedRows } from '@/test/lockOrder'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import type { Result } from '@/types/result'

export interface ClosureRace {
  waited: 'blocked' | 'settled'
  free: boolean | null
  result: Result<unknown, string>
}

export async function closureLockFirst(
  db: Db,
  ref: CaseRef | null,
  entry: () => Promise<Result<unknown, string>>,
): Promise<ClosureRace> {
  let free: boolean | null = null
  const held = await holdOpen(db, async (tx) => {
    await lockClosuresExclusive(tx)
  })
  const running = entry()
  const waited = await blockedOrSettled(db, running)
  if (ref !== null) {
    free = (await db.transaction((tx) => skipLockedRows(tx, ref))).length === 1
  }
  await held.commit()
  return { waited, free, result: await running }
}
