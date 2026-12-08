import type { Lifecycle, LifecycleTransition, StatePack } from '@/features/packs/schema'
import { XX_CITATION } from '../citation'

export const XX_CODE_ACT_9 = {
  label: 'Vellmora Code Act 9',
  url: 'https://laws.example/vellmora/code-board-act',
}

export const RECORD_SALE: LifecycleTransition = {
  key: 'record_sale',
  label: 'Record a sale of the property',
  from: ['issued', 'hearing_requested'],
  action: {
    type: 'staff_action',
    extraFields: [
      { key: 'new_party_name', label: 'New owner', type: 'text', required: true },
      { key: 'new_party_address', label: 'New owner address', type: 'text', required: false },
      { key: 'transferred_on', label: 'Transferred on', type: 'date', required: true },
      { key: 'document_id', label: 'Deed', type: 'text', required: false },
    ],
  },
  actors: ['official'],
  effects: [{ type: 'substitute_party', role: 'respondent' }],
  citation: XX_CODE_ACT_9,
}

function withSale(l: Lifecycle, sale: LifecycleTransition): Lifecycle {
  return l.key === 'xx.citation' ? { ...l, transitions: [...l.transitions, sale] } : l
}

export function salePack(sale: LifecycleTransition = RECORD_SALE): StatePack {
  const m = XX_CITATION.manifest
  return {
    ...XX_CITATION,
    manifest: { ...m, lifecycles: (m.lifecycles ?? []).map((l) => withSale(l, sale)) },
  }
}

export const XX_SALE_PACK: StatePack = salePack()
