import type { Tx } from '@/db/client'
import { applyLinkedBounds } from '@/features/lifecycle/clocks/linkedBounds'
import { loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'
import { isTerminalCategory } from './categories'
import {
  type ClockStepInput,
  cancelClocks,
  endableClocks,
  satisfyClock,
  stopClocks,
} from './clockPasses'
import { startClocks } from './clockStartPass'

export async function runClockPasses(
  tx: Tx,
  input: ClockStepInput,
  signal: AbortSignal,
): Promise<{ today: CivilDate | null }> {
  const pack = loadPack()
  const ctx = await loadFactContext(tx, input.ref, signal, input.decisionFacts, input.now)
  await cancelClocks(tx, input, pack, ctx, signal)
  for (const clock of await endableClocks(tx, input.ref)) {
    await satisfyClock(tx, pack, clock, ctx, signal)
  }
  if (input.entered !== null && isTerminalCategory(input.entered)) {
    await stopClocks(tx, input, signal)
  }
  await startClocks(tx, input, pack, ctx, signal)
  await applyLinkedBounds(tx, input.ref, pack, signal)
  return { today: ctx.today }
}
