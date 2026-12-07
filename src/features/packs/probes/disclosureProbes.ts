import { disclosureHolds, disclosureRuleOf } from '@/features/disclosure/rules'
import type { DisclosureRule } from '@/features/packs/schema/disclosureRules'
import { CONDITION_CONTEXT, conditionProbesAt } from './conditionCases'
import { type FieldProbe, probe } from './probe'

const RULE: DisclosureRule = {
  caseKind: 'enforcement_case',
  disclosable: { fact: 'event', event: 'received', occurred: true },
  citation: { label: 'Vellmora Records Act 3', url: 'https://laws.example/vellmora/records-act' },
}

function ruleProbe(mutate: (rule: DisclosureRule) => DisclosureRule): FieldProbe {
  return probe<DisclosureRule>({
    base: () => RULE,
    mutate,
    observe: (rule) => disclosureRuleOf({ disclosure: [rule] }, 'enforcement_case')?.citation,
  })
}

export function disclosureProbes(): Record<string, FieldProbe> {
  return {
    'disclosure.caseKind': probe<DisclosureRule>({
      base: () => RULE,
      mutate: (rule) => ({ ...rule, caseKind: 'citation' }),
      observe: (rule) => disclosureRuleOf({ disclosure: [rule] }, 'enforcement_case') !== null,
    }),
    'disclosure.citation.label': ruleProbe((rule) => ({
      ...rule,
      citation: { ...rule.citation, label: 'Vellmora Records Act 4' },
    })),
    'disclosure.citation.url': ruleProbe((rule) => ({
      ...rule,
      citation: { ...rule.citation, url: 'https://laws.example/vellmora/other' },
    })),
    ...conditionProbesAt('disclosure.disclosable', (disclosable) =>
      disclosureHolds({ ...RULE, disclosable }, CONDITION_CONTEXT),
    ),
  }
}
