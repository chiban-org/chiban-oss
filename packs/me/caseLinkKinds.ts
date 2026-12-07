import type { LinkKind } from '@/features/packs/schema'

export const ME_CASE_LINK_KINDS: LinkKind[] = [
  {
    key: 'me.inspection_of',
    label: 'Inspection of',
    shape: 'child',
    from: 'inspection',
    to: 'application',
  },
]
