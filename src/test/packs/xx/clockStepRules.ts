import type { PackRule, StatePack } from '@/features/packs/schema'
import { XX_APP_LIFECYCLES } from './appLifecycles'
import { xxPackWith } from './variants'

export const XX_CS_HEARING_KEY = 'xx.cs.hearing_window'
export const XX_CS_DELIVERY_DUE_KEY = 'xx.cs.delivery_due'

const PERMIT_ACT = { label: 'Vellmora Permit Act 14', url: 'https://laws.example/vellmora/14' }

const RULES: PackRule[] = [
  {
    kind: 'clock',
    key: XX_CS_HEARING_KEY,
    version: 1,
    label: 'Hold the hearing',
    citation: PERMIT_ACT,
    clockType: 'action_due',
    whose: 'board',
    startEvent: 'application_accepted',
    length: { unit: 'days', value: 30 },
    direction: 'after',
    consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
    extension: { allowed: false, note: 'The act provides no extension.' },
    waivable: false,
    onlyIfHearingScheduled: true,
    overridePolicy: { policy: 'fixed' },
  },
  {
    kind: 'clock',
    key: XX_CS_DELIVERY_DUE_KEY,
    version: 1,
    label: 'Deliver notice of the decision',
    citation: PERMIT_ACT,
    clockType: 'action_due',
    whose: 'board',
    startEvent: 'board_vote',
    length: { unit: 'days', value: 7 },
    direction: 'after',
    consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
    extension: { allowed: false, note: 'The act provides no extension.' },
    waivable: false,
    overridePolicy: { policy: 'fixed' },
  },
  {
    kind: 'decision_delivery',
    key: 'xx.cs.delivery',
    version: 1,
    label: 'Notice of the decision',
    citation: PERMIT_ACT,
    boardTypes: ['review_panel'],
    recipients: ['applicant'],
    methods: ['mail'],
    dueRuleKey: XX_CS_DELIVERY_DUE_KEY,
    overridePolicy: { policy: 'fixed' },
  },
]

const ALL_RULES = [...XX_APP_LIFECYCLES.manifest.rules, ...RULES]

export const XX_CLOCK_STEP_RULES: StatePack = xxPackWith({
  manifest: { ...XX_APP_LIFECYCLES.manifest, rules: ALL_RULES },
  pack: { ruleAreas: [{ title: 'All rules', rules: ALL_RULES }] },
})
