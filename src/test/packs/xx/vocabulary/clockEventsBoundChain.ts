import type { ClockRule, LinkKind, StatePack } from '@/features/packs/schema'
import { XX_CT_DECISION_KEY, XX_CT_REVIEW_STARTED, XX_LINKED_FLOOR } from './clockEventsBounds'

export const XX_CT_FOLLOW_KEY = 'xx.ct.follow'
export const XX_FOLLOWS = 'xx.follows'

const ACT_22 = { label: 'Vellmora Permit Act 22', url: 'https://laws.example/vellmora/22' }

const FOLLOWS_LINK: LinkKind = {
  key: XX_FOLLOWS,
  label: 'Follows a zoning permit',
  shape: 'prerequisite',
  from: 'application',
  to: 'application',
}

const CT_FOLLOW: ClockRule = {
  kind: 'clock',
  key: XX_CT_FOLLOW_KEY,
  version: 1,
  label: 'Follow-on decision deadline',
  citation: ACT_22,
  clockType: 'action_due',
  whose: 'board',
  startEvent: XX_CT_REVIEW_STARTED,
  length: { unit: 'days', value: 35 },
  direction: 'after',
  consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  overridePolicy: { policy: 'fixed' },
  bounds: { floor: { link: XX_FOLLOWS, clock: XX_CT_DECISION_KEY, plusDays: 10 } },
}

const base = XX_LINKED_FLOOR.manifest

export const XX_LINKED_CHAIN: StatePack = {
  ...XX_LINKED_FLOOR,
  manifest: {
    ...base,
    rules: [...base.rules, CT_FOLLOW],
    linkKinds: [...(base.linkKinds ?? []), FOLLOWS_LINK],
  },
}
