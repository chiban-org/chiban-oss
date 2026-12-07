export const FIELDS_WITHOUT_CONSUMER: readonly string[] = [
  'hold_kind.citation.label',
  'hold_kind.citation.url',
  'link_kind.targetsMove',
]

export const FIELDS_READ_ONLY_THROUGH_THE_DATABASE: readonly string[] = [
  'hold_kind.admitsAppeals',
  'hold_kind.blocksMoves',
  'hold_kind.label',
  'hold_kind.portalStatusLabel',
  'hold_kind.statusLabel',
  'link_kind.mayReopen',
]
