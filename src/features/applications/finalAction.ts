import type { Tx } from '@/db/client'
import { eventMovesClocks } from '@/features/clocks/ruleEngine'
import { startClocksFor } from '@/features/clocks/startClocks'
import { loadPack } from '@/features/packs/loadPack'
import type { DecisionOutcome } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

const FINAL_OUTCOMES: readonly DecisionOutcome[] = [
  'approved',
  'approved_with_conditions',
  'denied',
]

export function isFinalOutcome(outcome: DecisionOutcome): boolean {
  return FINAL_OUTCOMES.includes(outcome)
}

export async function emitFinalActionTaken(
  tx: Tx,
  input: { applicationId: string; on: CivilDate; outcome: DecisionOutcome },
  signal: AbortSignal,
): Promise<void> {
  if (!eventMovesClocks(loadPack().rules, 'final_action_taken')) return
  await startClocksFor(
    tx,
    input.applicationId,
    'final_action_taken',
    input.on,
    signal,
    undefined,
    undefined,
    { outcome: input.outcome },
  )
}
