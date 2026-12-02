import type { LocalOptionsDeclaration } from '@/features/packs/schema'

export const NH_LOCAL_OPTIONS: LocalOptionsDeclaration = {
  options: [
    {
      kind: 'on_off',
      key: 'building_permits',
      label: 'The town issues building permits',
      historyLabel: 'Permits enabled',
      citation: { label: 'RSA 155-A:3', url: 'https://gc.nh.gov/rsa/html/XII/155-A/155-A-3.htm' },
      default: true,
      gates: { classifications: ['nh.building_permit'], provisionKinds: [] },
    },
    {
      kind: 'choice',
      key: 'building_code_choice',
      label: 'Building code the town enforces',
      historyLabel: 'Code choice',
      citation: { label: 'RSA 155-A:2', url: 'https://gc.nh.gov/rsa/html/XII/155-A/155-A-2.htm' },
      choices: [{ key: 'state_code', label: 'State building code' }],
      none: { label: 'No building code' },
      default: 'state_code',
      gates: { classifications: [], provisionKinds: ['building_code'] },
    },
  ],
  townFacts: [],
  constraints: [],
}
