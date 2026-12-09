import type {
  AppealRoute,
  ClockRule,
  Lifecycle,
  PackRule,
  StatePack,
} from '@/features/packs/schema'
import { ROUTE_OPENED_EVENT } from '@/features/packs/schema/lifecycle'
import { XX_PACK } from './index'
import { xxPackWith } from './variants'

const ENFORCEMENT_ACT = {
  label: 'Vellmora Enforcement Act 3',
  url: 'https://laws.example/vellmora/enforcement-act',
}

export const XX_ORDER_REVIEW = 'xx.order.review'
export const XX_ORDER_FAILURE_WINDOW = 'xx.order.failure_window'
const ORDER_ISSUED = 'xx.order_issued'

const BASE: Omit<ClockRule, 'key' | 'label' | 'clockType' | 'whose' | 'startEvent' | 'length'> = {
  kind: 'clock',
  version: 1,
  citation: ENFORCEMENT_ACT,
  direction: 'after',
  consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  overridePolicy: { policy: 'fixed' },
}

const REVIEW: ClockRule = {
  ...BASE,
  key: XX_ORDER_REVIEW,
  label: 'Officer reviews the issued order',
  clockType: 'action_due',
  whose: 'official',
  startEvent: ORDER_ISSUED,
  length: { unit: 'days', value: 10 },
}

const FAILURE_WINDOW: ClockRule = {
  ...BASE,
  key: XX_ORDER_FAILURE_WINDOW,
  label: 'Appeal for failure to review the order',
  clockType: 'filing_window',
  whose: 'third_party',
  startEvent: ROUTE_OPENED_EVENT,
  length: { unit: 'days', value: 45 },
  consequence: { kind: 'appeal_untimely', text: 'The appeal is late.' },
}

export const XX_ORDER_FAILURE_ROUTE: AppealRoute = {
  key: 'xx.order_failure',
  label: 'Appeal for failure to review the order',
  from: { overdueClock: XX_ORDER_REVIEW },
  lifecycle: 'xx.order_appeal',
  linkKind: 'xx.order_appeal_of',
  openWith: 'file',
  node: null,
  windowRuleKey: XX_ORDER_FAILURE_WINDOW,
  citation: ENFORCEMENT_ACT,
}

function reviewedOrder(l: Lifecycle): Lifecycle {
  if (l.key !== 'xx.order') return l
  return {
    ...l,
    clockRules: [XX_ORDER_REVIEW, XX_ORDER_FAILURE_WINDOW],
    transitions: l.transitions.map((t) =>
      t.key === 'issue_order' ? { ...t, emits: [...(t.emits ?? []), ORDER_ISSUED] } : t,
    ),
  }
}

const base = XX_PACK.manifest
const RULES: PackRule[] = [...base.rules, REVIEW, FAILURE_WINDOW]

export const XX_ORDER_OVERDUE_ROUTE: StatePack = xxPackWith({
  manifest: {
    ...base,
    rules: RULES,
    lifecycles: (base.lifecycles ?? []).map(reviewedOrder),
    events: [...(base.events ?? []), { key: ORDER_ISSUED, label: 'Order issued' }],
  },
  pack: {
    ruleAreas: [{ title: 'All rules', rules: RULES }],
    appealRoutes: [...XX_PACK.appealRoutes, XX_ORDER_FAILURE_ROUTE],
  },
})
