import { conditionHolds } from '@/features/localOptions/evaluate'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { isBuildingPermit, packRoles } from '@/features/packs/roles'
import type { LocalOptionValues } from '@/features/packs/schema'

export function codeEditionApplies(
  classification: string | undefined,
  snapshot: LocalOptionValues,
): boolean {
  const { rules } = packRoles()
  if (
    !isBuildingPermit(classification) ||
    rules.codeEditionGate === null ||
    rules.codeEditionRecord === null
  ) {
    return false
  }
  const gate = ruleByKey(loadPack(), rules.codeEditionGate)
  if (gate.kind !== 'gate' || gate.appliesWhen === undefined) return true
  return conditionHolds(gate.appliesWhen, snapshot, loadPack().localOptions)
}
