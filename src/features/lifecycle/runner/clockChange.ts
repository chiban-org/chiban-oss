import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import type { ClockRow } from '@/features/clocks/adjustClock'
import type { ClockStatus, FactEvent } from '@/features/lifecycle/facts/types'
import { notifyClockChange } from '@/features/lifecycle/vocabulary'
import type { CivilDate } from '@/types/civilDate'

export function eventsForClock(
  clock: Pick<ClockRow, 'instanceKey'>,
  events: readonly FactEvent[],
): FactEvent[] {
  return events.filter(
    (e) => (e.instanceKey ?? null) === null || e.instanceKey === clock.instanceKey,
  )
}

async function freshRow(tx: Tx, clock: ClockRow): Promise<ClockRow> {
  const [row] = await tx.select().from(clocks).where(eq(clocks.id, clock.id))
  return row ?? clock
}

export async function reportClockChange(
  tx: Tx,
  change: { clock: ClockRow; to: ClockStatus; on: CivilDate },
  signal: AbortSignal,
): Promise<void> {
  const clock = await freshRow(tx, change.clock)
  await notifyClockChange(
    tx,
    { clock, from: change.clock.status, to: change.to, on: change.on },
    signal,
  )
}

export async function reportClockStart(
  tx: Tx,
  clock: ClockRow | undefined,
  on: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  if (clock === undefined) return
  await notifyClockChange(tx, { clock, from: null, to: clock.status, on }, signal)
}
