export const DECISION_CLASSES = ['legislative', 'quasi_judicial', 'administrative'] as const
export type DecisionClass = (typeof DECISION_CLASSES)[number]

export function decisionClassLabel(decisionClass: DecisionClass): string {
  if (decisionClass === 'quasi_judicial') return 'Quasi-judicial'
  return decisionClass === 'legislative' ? 'Legislative' : 'Administrative'
}

export const DECISION_OF = ['latest_decision', 'parent_decision'] as const

export interface DecisionClassCondition {
  fact: 'decisionClass'
  of: (typeof DECISION_OF)[number]
  in: DecisionClass[]
}

export function decisionClassText(cond: DecisionClassCondition): string {
  const whose =
    cond.of === 'parent_decision' ? "the parent case's latest decision" : 'the latest decision'
  const classes = cond.in.map((c) => decisionClassLabel(c).toLowerCase()).join(' or ')
  return `${whose} is ${classes}`
}
