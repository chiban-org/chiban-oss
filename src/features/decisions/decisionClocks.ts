import { operationOfLawEffects } from '@/features/clocks/operationOfLawRule'
import { keysSatisfiedByDecision } from '@/features/clocks/ruleEngine'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { packRoles, presentKeys } from '@/features/packs/roles'

function metByDeciding(key: string): boolean {
  return operationOfLawEffects(ruleByKey(loadPack(), key))?.metByDecisionNotice !== true
}

function satisfiedByDecisionKeys(): string[] {
  const { rules } = loadPack()
  const operationOfLawKeys = rules
    .filter((rule) => operationOfLawEffects(rule)?.metByDecisionNotice === false)
    .map((rule) => rule.key)
  return [...new Set([...keysSatisfiedByDecision(rules), ...operationOfLawKeys])]
}

function withSatisfiedByDecision(keys: string[]): string[] {
  return [...new Set([...keys, ...satisfiedByDecisionKeys()])]
}

export function boardDecisionDeadlineKeys(): string[] {
  const { rules } = packRoles()
  return withSatisfiedByDecision(presentKeys([rules.planningBoardDecision, rules.zbaDecision]))
}

export function decisionDeadlineKeys(): string[] {
  return withSatisfiedByDecision(
    presentKeys([packRoles().rules.buildingPermitDecision, ...boardDecisionDeadlineKeys()]),
  )
}

export function boardDecisionClockKeys(): string[] {
  return boardDecisionDeadlineKeys().filter(metByDeciding)
}

export function decisionClockKeys(): string[] {
  return decisionDeadlineKeys().filter(metByDeciding)
}
