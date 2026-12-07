import type { LinkKind } from '@/features/packs/schema'

export const KY_CASE_LINK_KINDS: LinkKind[] = [
  {
    key: 'ky.citation_of',
    label: 'Citation of',
    shape: 'child',
    from: 'citation',
    to: 'enforcement_case',
    mayReopen: true,
  },
  {
    key: 'ky.inspection_of',
    label: 'Inspection of',
    shape: 'child',
    from: 'inspection',
    to: 'application',
  },
]
