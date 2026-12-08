import type { Db } from '@/db/client'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { lockVestingPartners } from '@/features/vesting/partnerLocks'
import type { CivilDate } from '@/types/civilDate'
import { vocabularySweeps } from './index'

export async function runVocabularySweeps(
  db: Db,
  today: CivilDate,
  signal: AbortSignal,
): Promise<{ failures: string[] }> {
  const failures: string[] = []
  for (const sweep of vocabularySweeps()) {
    const refs = await db.transaction((tx) => sweep.cases(tx, today))
    for (const ref of refs) {
      signal.throwIfAborted()
      try {
        await db.transaction(async (tx) => {
          await lockClosuresShared(tx)
          await lockVestingPartners(tx, ref)
          await sweep.sweepCase(tx, ref, today, signal)
        })
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') throw error
        const message = error instanceof Error ? error.message : String(error)
        failures.push(`${ref.kind} ${ref.id}: ${message}`)
      }
    }
  }
  return { failures }
}
