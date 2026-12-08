import type { Lifecycle, LifecycleTransition, StatePack } from '@/features/packs/schema'
import { FULL_PACK } from '@/test/deliveryFixtures'
import { XX_BOARD_HEARING_KEY } from '@/test/packs/xx/hearingLifecycle'

export const TRANSFER_APPLICATION = 'transfer_application'

const TRANSFER: LifecycleTransition = {
  key: TRANSFER_APPLICATION,
  label: 'Record a transfer of the application',
  from: ['submitted', 'under_review'],
  action: {
    type: 'staff_action',
    extraFields: [
      { key: 'new_party_name', label: 'New applicant', type: 'text', required: true },
      { key: 'new_party_address', label: 'New applicant address', type: 'text', required: false },
      { key: 'transferred_on', label: 'Transferred on', type: 'date', required: true },
    ],
  },
  actors: ['official'],
  effects: [{ type: 'substitute_party', role: 'applicant' }],
  citation: { label: 'Vellmora Permit Act 12', url: 'https://laws.example/vellmora/permit-act' },
}

function withTransfer(l: Lifecycle): Lifecycle {
  return l.key === XX_BOARD_HEARING_KEY ? { ...l, transitions: [...l.transitions, TRANSFER] } : l
}

export const TRANSFER_PACK: StatePack = {
  ...FULL_PACK,
  manifest: {
    ...FULL_PACK.manifest,
    lifecycles: (FULL_PACK.manifest.lifecycles ?? []).map(withTransfer),
  },
}
