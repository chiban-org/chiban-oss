import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { applications } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { setSubstep } from '@/features/applications/transition'
import type { Actor } from '@/features/auth/actor'
import { declaresSubstep } from '@/features/boards/boardOf'
import { startClocksFor } from '@/features/clocks/startClocks'
import type { ScheduleError } from '@/features/hearings/hearings'
import { moveApplication } from '@/features/lifecycle/kinds/applicationMoves'
import { townToday } from '@/features/town/today'
import { err, ok, type Result } from '@/types/result'

export async function openZbaHearing(
  tx: Tx,
  actor: Actor,
  opened: { applicationId: string; hearingId: string },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, ScheduleError>> {
  const { applicationId, hearingId } = opened
  const app = await loadApplicationContext(tx, applicationId, signal)
  if (app === null) return err('not_found')
  const today = await townToday(tx, now, signal)
  const moved = await moveApplication(
    tx,
    actor,
    {
      applicationId,
      purpose: 'open_hearing',
      coreTarget: 'under_review',
      payload: { hearing_id: hearingId },
      expectedRowVersion: app.rowVersion,
      effectiveOn: today,
    },
    signal,
    now,
  )
  if (!moved.ok) {
    return err(typeof moved.error === 'string' ? 'invalid_state' : moved.error)
  }
  await tx
    .update(applications)
    .set({ completedDate: today })
    .where(eq(applications.id, applicationId))
  if (declaresSubstep(app, 'under_review', 'hearing')) {
    const stepped = await setSubstep(
      tx,
      actor,
      { applicationId, substep: 'hearing', expectedRowVersion: moved.value.rowVersion },
      signal,
    )
    if (!stepped.ok) return err('invalid_state')
  }
  if (app.lifecycleKey === null) {
    await startClocksFor(tx, applicationId, 'application_accepted', today, signal)
  }
  return ok(undefined)
}
