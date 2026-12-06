import type { Tx } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import { DOCUMENT_GATE_KEYS } from '@/features/gates/documentGates'
import { evaluateGates } from '@/features/gates/evaluateGates'
import type { PlannedMove } from './registry'

export async function decisionDocumentsProvided(
  tx: Tx,
  move: PlannedMove,
  signal: AbortSignal,
): Promise<boolean> {
  const decides = move.toCategory === 'decided' && move.fromCategory !== 'decided'
  if (!decides || move.byLaw) return true
  const app = await loadApplicationContext(tx, move.case.id, signal)
  if (app === null) return true
  const gates = await evaluateGates(tx, app, 'decided', move.effectiveOn, signal)
  return !gates.some((g) => g.key === DOCUMENT_GATE_KEYS.decided && g.effective === 'blocked')
}
