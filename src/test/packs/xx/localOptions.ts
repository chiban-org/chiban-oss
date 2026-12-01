import type {
  ChoiceOption,
  LocalOptionConstraint,
  LocalOptionsDeclaration,
  OnOffOption,
} from '@/features/packs/schema'

export const XX_PERMITS_OPTION: OnOffOption = {
  kind: 'on_off',
  key: 'xx.permits_issued',
  label: 'The town issues Vellmora building permits',
  citation: {
    label: 'Vellmora Permit Act 2',
    url: 'https://laws.example/vellmora/permit-act',
  },
  default: true,
  gates: { classifications: ['xx.building_permit'], provisionKinds: [] },
}

export const XX_CODE_OPTION: ChoiceOption = {
  kind: 'choice',
  key: 'xx.code',
  label: 'Vellmora code the town enforces',
  citation: {
    label: 'Vellmora Permit Act 3',
    url: 'https://laws.example/vellmora/permit-act',
  },
  choices: [
    { key: 'xx.code.a', label: 'Vellmora Code A' },
    { key: 'xx.code.b', label: 'Vellmora Code B' },
  ],
  none: { label: 'No Vellmora code' },
  default: 'xx.code.a',
  gates: { classifications: [], provisionKinds: ['building_code'] },
}

export const XX_HOUSEHOLDS_CONSTRAINT: LocalOptionConstraint = {
  fact: 'xx.households',
  above: 4000,
  option: 'xx.code',
  mustBe: 'xx.code.b',
  refusal: 'towns over 4000 households must enforce Vellmora Code B',
}

export const XX_LOCAL_OPTIONS: LocalOptionsDeclaration = {
  options: [XX_PERMITS_OPTION, XX_CODE_OPTION],
  townFacts: [{ key: 'xx.households', label: 'Households' }],
  constraints: [XX_HOUSEHOLDS_CONSTRAINT],
}

export const XX_NO_BUILDING_LOCAL_OPTIONS: LocalOptionsDeclaration = {
  options: [{ ...XX_CODE_OPTION, choices: [], default: null }],
  townFacts: [],
  constraints: [],
}
