import { AppError, ErrorIds } from '@/constants/errorIds'
import { varianceValidity } from '@/features/decisions/recording'
import {
  buildGateDefinition,
  type GateDefinition,
  type GateEvaluator,
  registerGate,
} from '@/features/gates/registry'
import { reliedVariances } from '@/features/lifecycle/links/reliance'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { packRoles } from '@/features/packs/roles'
import type { GateRule } from '@/features/packs/schema'

export { linkVarianceReliance, unlinkVarianceReliance } from '@/features/lifecycle/links/reliance'

function gateRule(key: string): GateRule {
  const rule = ruleByKey(loadPack(), key)
  if (rule.kind !== 'gate') {
    throw new AppError(ErrorIds.PACK_UNKNOWN_RULE, 'Not a gate rule', { key: rule.key })
  }
  return rule
}

export function reliesOnUnrecordedReason(number: string): string {
  return `Relies on ${number}, which is not valid until its certificate is recorded.`
}

const reliedVarianceRecorded: GateEvaluator = async (tx, app, _today, signal) => {
  const links = await reliedVariances(tx, app.id)
  if (links.length === 0) return { status: 'pass', notApplicable: true }
  const reasons: string[] = []
  for (const link of links) {
    const validity = await varianceValidity(tx, link.id, signal)
    if (validity === 'pending_recording' || validity === 'void') {
      reasons.push(reliesOnUnrecordedReason(link.number))
    }
  }
  return reasons.length === 0
    ? { status: 'pass' }
    : { status: 'blocked', reason: reasons.join(' ') }
}

export function varianceGateDefinitions(): GateDefinition[] {
  const key = packRoles().gates.varianceRecorded
  if (key === null) return []
  const rule = gateRule(key)
  if (rule.condition !== undefined) return []
  return [{ ...buildGateDefinition(rule, reliedVarianceRecorded), boundBy: null }]
}

for (const gate of varianceGateDefinitions()) registerGate(gate)
