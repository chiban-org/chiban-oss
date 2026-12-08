import type { Lifecycle, PackManifest, StatePack } from '@/features/packs/schema'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'

export const XX_NO_RULING_RECORDED = 'xx.no_ruling_recorded'

export const XX_NULL_OUTCOME: Lifecycle = {
  key: 'xx.null_outcome',
  version: 1,
  caseKind: 'enforcement_case',
  initial: 'before_court',
  states: [
    { key: 'before_court', label: 'Before the court', category: 'open' },
    { key: 'granted', label: 'Granted', category: 'closed_approved', terminal: true },
    { key: 'closed', label: 'Closed without a ruling', category: 'closed_other', terminal: true },
  ],
  transitions: [
    {
      key: 'rule',
      label: 'Record the ruling',
      from: 'before_court',
      to: { granted: 'granted', no_ruling: null },
      action: { type: 'court_ruling', outcomes: ['granted', 'no_ruling'] },
      actors: ['court'],
      outcomeEmits: { no_ruling: [XX_NO_RULING_RECORDED] },
    },
    {
      key: 'close_without_ruling',
      label: 'Close without a ruling',
      from: 'before_court',
      to: 'closed',
      action: { type: 'staff_action' },
      actors: ['official'],
      when: { fact: 'event', event: XX_NO_RULING_RECORDED, occurred: true },
    },
  ],
}

export function withNullOutcomeEvent(pack: StatePack): StatePack {
  const manifest: PackManifest = {
    ...pack.manifest,
    events: [
      ...(pack.manifest.events ?? []),
      { key: XX_NO_RULING_RECORDED, label: 'No ruling recorded' },
    ],
  }
  return { ...pack, manifest }
}

export const XX_NULL_OUTCOME_MANIFEST: PackManifest = {
  ...withNullOutcomeEvent(XX_LIFECYCLE).manifest,
  lifecycles: [...(XX_LIFECYCLE.manifest.lifecycles ?? []), XX_NULL_OUTCOME],
}
