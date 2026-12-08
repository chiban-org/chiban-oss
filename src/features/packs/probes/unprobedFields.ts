import {
  VOCABULARY_FIELDS_WITHOUT_A_SYNCHRONOUS_READER,
  VOCABULARY_FIELDS_WITHOUT_CONSUMER,
} from './vocabulary'

export const FIELDS_WITHOUT_CONSUMER: readonly string[] = [
  'hold_kind.citation.label',
  'hold_kind.citation.url',
  'link_kind.targetsMove',
  'authority_slot.citation.url',
  'ordering_slot.citation.label',
  'ordering_slot.citation.url',
  'vesting_kind.citation.label',
  'vesting_kind.citation.url',
  'area_kind.citation.url',
  'appeal_route.citation.label',
  'appeal_route.citation.url',
  ...VOCABULARY_FIELDS_WITHOUT_CONSUMER,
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
  'area_kind.citation.label',
  'appeal_route.admittedWhileHeld',
  'appeal_route.key',
  'appeal_route.label',
  'appeal_route.windowStartsFrom',
  ...VOCABULARY_FIELDS_WITHOUT_A_SYNCHRONOUS_READER,
]
