import type { AppealRoute, ClockRule, PackRule, StatePack } from '@/features/packs/schema'
import { ROUTE_OPENED_EVENT } from '@/features/packs/schema/lifecycle'
import { XX_APPEAL_CASES, XX_APPEAL_OF, XX_APPEAL_ROUTES } from './appealLifecycles'
import { xxPackWith } from './variants'

const MA_143_100 = {
  label: 'Massachusetts G.L. c. 143, § 100',
  url: 'https://malegislature.gov/Laws/GeneralLaws/PartI/TitleXX/Chapter143/Section100',
}

export const XX_BO_ACTION = 'xx.bo.action'
export const XX_FAILURE_WINDOW = 'xx.appeal.failure_window'
export const XX_OVERDUE_TYPE = 'BPO'

const BASE: Omit<ClockRule, 'key' | 'label' | 'clockType' | 'whose' | 'startEvent' | 'length'> = {
  kind: 'clock',
  version: 1,
  citation: MA_143_100,
  direction: 'after',
  consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  overridePolicy: { policy: 'fixed' },
}

const ACTION: ClockRule = {
  ...BASE,
  key: XX_BO_ACTION,
  label: 'Building official acts on the application',
  clockType: 'action_due',
  whose: 'official',
  startEvent: 'application_received',
  length: { unit: 'days', value: 30 },
}

const FAILURE_WINDOW: ClockRule = {
  ...BASE,
  key: XX_FAILURE_WINDOW,
  label: 'Appeal for failure to act',
  clockType: 'filing_window',
  whose: 'third_party',
  startEvent: ROUTE_OPENED_EVENT,
  length: { unit: 'days', value: 45 },
  consequence: { kind: 'appeal_untimely', text: 'The appeal is late.' },
}

export const XX_FAILURE_TO_ACT: AppealRoute = {
  key: 'xx.failure_to_act',
  label: 'Appeal for failure to act',
  from: { overdueClock: XX_BO_ACTION },
  lifecycle: 'xx.board_appeal',
  linkKind: XX_APPEAL_OF,
  openWith: 'file',
  node: null,
  windowRuleKey: XX_FAILURE_WINDOW,
  citation: MA_143_100,
}

const base = XX_APPEAL_CASES.manifest
const RULES: PackRule[] = [...base.rules, ACTION, FAILURE_WINDOW]

export const XX_OVERDUE_ROUTE: StatePack = xxPackWith({
  manifest: {
    ...base,
    rules: RULES,
  },
  pack: {
    ruleAreas: [{ title: 'All rules', rules: RULES }],
    appealRoutes: [...XX_APPEAL_ROUTES, XX_FAILURE_TO_ACT],
  },
})
