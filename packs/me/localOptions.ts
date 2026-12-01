import { SECTION_9724 } from '@packs/me/rules/building'
import type { LocalOptionsDeclaration } from '@/features/packs/schema'

export const ME_LOCAL_OPTIONS: LocalOptionsDeclaration = {
  options: [
    {
      kind: 'on_off',
      key: 'building_permits',
      label: 'The town issues building permits',
      historyLabel: 'Permits enabled',
      citation: SECTION_9724,
      default: true,
      gates: { classifications: ['me.building_permit'], provisionKinds: [] },
    },
    {
      kind: 'choice',
      key: 'building_code_choice',
      label: 'Building code the town enforces',
      historyLabel: 'Code choice',
      citation: SECTION_9724,
      choices: [
        { key: 'me.code.mubc', label: 'Maine Uniform Building Code' },
        { key: 'me.code.muec', label: 'Maine Uniform Energy Code' },
        { key: 'me.code.mubec', label: 'Maine Uniform Building and Energy Code' },
      ],
      none: { label: 'No building code' },
      default: null,
      gates: { classifications: [], provisionKinds: ['building_code'] },
    },
  ],
  townFacts: [{ key: 'residents', label: 'Residents', historyLabel: 'Residents' }],
  constraints: [
    {
      fact: 'residents',
      above: 4000,
      option: 'building_code_choice',
      mustBe: 'me.code.mubec',
      refusal: 'towns over 4000 residents must enforce Maine Uniform Building and Energy Code',
    },
  ],
}
