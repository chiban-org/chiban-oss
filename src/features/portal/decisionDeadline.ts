import { loadPack } from '@/features/packs/loadPack'
import { packRoles, presentKeys } from '@/features/packs/roles'
import type { PackRule, ReservedEvent } from '@/features/packs/schema'

const DECIDED: ReservedEvent = 'decided'

export interface VersionedClock {
  ruleKey: string
  ruleVersion: number
}

function ruleOfClock(clock: VersionedClock): PackRule | undefined {
  const versions = loadPack().rules.filter((r) => r.key === clock.ruleKey)
  return (
    versions.find((r) => r.version === clock.ruleVersion) ??
    versions.reduce<PackRule | undefined>(
      (best, r) => (best === undefined || r.version > best.version ? r : best),
      undefined,
    )
  )
}

function metByDecided(rule: PackRule | undefined): boolean {
  if (rule?.kind !== 'clock') return false
  const { consequence } = rule
  if (consequence.kind === 'by_operation_of_law' && consequence.satisfiedBy === 'decision') {
    return true
  }
  if (rule.satisfiedBy === undefined) return false
  const events = Array.isArray(rule.satisfiedBy) ? rule.satisfiedBy : rule.satisfiedBy.allOf
  return events.includes(DECIDED)
}

function decisionRoleKeys(): Set<string> {
  const { rules } = packRoles()
  return new Set(
    presentKeys([rules.buildingPermitDecision, rules.planningDecision, rules.appealsDecision]),
  )
}

export function isDecisionDeadline(clock: VersionedClock): boolean {
  return decisionRoleKeys().has(clock.ruleKey) || metByDecided(ruleOfClock(clock))
}
