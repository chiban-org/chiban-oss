import { CLOSURE_GATE_KEY } from '@/features/gates/coreGates'
import { DOCUMENT_GATE_KEYS } from '@/features/gates/documentGates'
import type { GateResult } from '@/features/gates/evaluateGates'

export function gatesForClosureReason(
  results: GateResult[],
  reason: string | undefined,
): GateResult[] {
  if (reason === undefined || reason === 'final_action') return results
  const certificate = reason === 'certificate_of_occupancy'
  return results.filter(
    (g) => g.key !== CLOSURE_GATE_KEY && (certificate || g.key !== DOCUMENT_GATE_KEYS.closed),
  )
}
