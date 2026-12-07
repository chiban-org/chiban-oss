export const FIELDS_WITHOUT_CONSUMER: readonly string[] = [
  'hold_kind.citation.label',
  'hold_kind.citation.url',
  'link_kind.targetsMove',
  'authority_slot.citation.url',
  'ordering_slot.citation.label',
  'ordering_slot.citation.url',
  'vesting_kind.citation.label',
  'vesting_kind.citation.url',
]

export const FIELDS_WITHOUT_A_SYNCHRONOUS_READER: readonly string[] = [
  'hold_kind.admitsAppeals',
  'hold_kind.blocksMoves',
  'hold_kind.label',
  'hold_kind.portalStatusLabel',
  'hold_kind.statusLabel',
  'link_kind.mayReopen',
  'authority_slot.label',
  'authority_slot.citation.label',
  'authority_slot.legalEffects.key',
  'authority_slot.legalEffects.label',
  'vesting_kind.fixedBy.on',
  'vesting_kind.fixedBy.on.link',
  'vesting_kind.label',
  'vesting_kind.term.unit',
  'vesting_kind.term.value',
]
