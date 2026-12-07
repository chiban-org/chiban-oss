import type { Lifecycle, LinkKind } from '@/features/packs/schema'

export const XX_CITATION_LIFECYCLES: Lifecycle[] = []

export const XX_CITATION_LINK_KINDS: LinkKind[] = [
  {
    key: 'xx.citation_of',
    label: 'Citation of',
    shape: 'child',
    from: 'citation',
    to: 'enforcement_case',
    mayReopen: true,
  },
]
