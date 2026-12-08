import type {
  AppealRoute,
  ClockRule,
  CountingPolicy,
  Lifecycle,
  LifecycleState,
  LifecycleTransition,
  LinkKind,
  StatePack,
} from '@/features/packs/schema'
import { XX_COUNTING } from './calendar'
import { XX_PACK } from './index'
import { xxPackWith } from './variants'

const RECORDS_ACT = 'https://laws.example/vellmora/records-act'
const RECORDS_ACT_2 = 'Vellmora Records Act 2'
const act = (section: number) => ({ label: `Vellmora Records Act ${section}`, url: RECORDS_ACT })
export const XX_PROMPTLY = 'xx.rtk.promptly'
export const XX_PROMPTLY_REOPENED = 'xx.rtk.promptly_reopened'
export const XX_REQUEST_REOPENED = 'xx.request_reopened'
export const XX_RECORDS_APPEAL_OF = 'xx.records_appeal_of'
export const XX_RECORDS_APPEAL = 'xx.records_appeal'
export const XX_RECORDS_CALENDAR = 'xx.records_calendar'

export const XX_RECORDS_CALENDAR_POLICY: CountingPolicy = {
  ...XX_COUNTING,
  shortPeriod: { underDays: null, citation: RECORDS_ACT_2 },
  rollForward: { scope: 'every_after_period', citation: RECORDS_ACT_2 },
}

export const XX_RTK_RESPONSE_DAYS: ClockRule = {
  kind: 'clock',
  key: 'xx.rtk.response_days',
  version: 1,
  label: 'Records request answered in days',
  citation: { label: RECORDS_ACT_2, url: RECORDS_ACT },
  clockType: 'action_due',
  whose: 'official',
  startEvent: 'received',
  length: { unit: 'days', value: 5 },
  direction: 'after',
  consequence: { kind: 'none_stated', text: 'The request shows as overdue.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  overridePolicy: { policy: 'fixed' },
  countingProfile: XX_RECORDS_CALENDAR,
}

function promptlyRule(key: string, startEvent: string, section: number): ClockRule {
  return {
    kind: 'clock',
    key,
    version: 1,
    label: 'Records request answered promptly',
    citation: act(section),
    clockType: 'action_due',
    whose: 'official',
    startEvent,
    length: { unit: 'none' },
    direction: 'after',
    consequence: {
      kind: 'lifecycle_outcome',
      text: 'The request is treated as denied when the town records that it was not answered promptly.',
    },
    extension: { allowed: false, note: 'The act provides no extension.' },
    waivable: false,
    overridePolicy: { policy: 'fixed' },
  }
}

const PROMPTLY_RULES: ClockRule[] = [
  promptlyRule(XX_PROMPTLY, 'received', 4),
  promptlyRule(XX_PROMPTLY_REOPENED, XX_REQUEST_REOPENED, 5),
]

const OFFICIAL = { action: { type: 'staff_action' as const }, actors: ['official'] }

function deemedDenied(key: string, clock: string): LifecycleTransition {
  return {
    key,
    label: 'Treated as denied',
    from: 'open',
    to: 'denied',
    action: { type: 'staff_action' },
    actors: ['operation_of_law'],
    citation: act(4),
    operationOfLaw: { clock, trigger: 'on_record', effectiveOn: 'request_on' },
  }
}

const terminal = (
  key: string,
  label: string,
  category: LifecycleState['category'],
): LifecycleState => ({
  key,
  label,
  category,
  terminal: true,
})

export const XX_RECORDS_REQUEST_MA: Lifecycle = {
  key: 'xx.records_request_ma',
  version: 1,
  caseKind: 'records_request',
  label: 'Records request',
  initial: 'open',
  clockRules: [XX_RTK_RESPONSE_DAYS.key, XX_PROMPTLY, XX_PROMPTLY_REOPENED],
  states: [
    { key: 'open', label: 'Open', category: 'open' },
    terminal('produced', 'Records produced', 'closed_approved'),
    terminal('denied', 'Denied', 'closed_denied'),
    terminal('withdrawn', 'Withdrawn by the requester', 'closed_other'),
  ],
  transitions: [
    { key: 'produce', label: 'Produce the records', from: 'open', to: 'produced', ...OFFICIAL },
    {
      key: 'deny',
      label: 'Deny the request',
      from: 'open',
      to: 'denied',
      ...OFFICIAL,
      purpose: 'deny',
      citation: act(3),
    },
    deemedDenied('deemed_denied', XX_PROMPTLY),
    deemedDenied('deemed_denied_again', XX_PROMPTLY_REOPENED),
    {
      key: 'reopen_by_order',
      label: 'Reopened on the supervisor order',
      from: 'denied',
      to: 'open',
      ...OFFICIAL,
      purpose: 'reopen',
      reopens: true,
      emits: [XX_REQUEST_REOPENED],
      citation: act(5),
    },
    {
      key: 'withdraw',
      label: 'Record the withdrawal',
      from: 'open',
      to: 'withdrawn',
      ...OFFICIAL,
      purpose: 'withdraw',
    },
  ],
}

export const XX_RECORDS_APPEAL_LIFECYCLE: Lifecycle = {
  key: XX_RECORDS_APPEAL,
  version: 1,
  caseKind: 'appeal',
  initial: 'lodged',
  states: [
    { key: 'lodged', label: 'Lodged', category: 'intake' },
    { key: 'filed', label: 'Filed', category: 'open' },
    terminal('ordered', 'Production ordered', 'closed_approved'),
    terminal('refused', 'Order refused', 'closed_denied'),
  ],
  transitions: [
    { key: 'file', label: 'File the appeal', from: 'lodged', to: 'filed', ...OFFICIAL },
    {
      key: 'order_production',
      label: 'Order the records produced',
      from: 'filed',
      to: 'ordered',
      ...OFFICIAL,
      citation: act(5),
      effects: [{ type: 'move_parent', link: XX_RECORDS_APPEAL_OF, transition: 'reopen_by_order' }],
    },
    {
      key: 'refuse_order',
      label: 'Refuse to order production',
      from: 'filed',
      to: 'refused',
      ...OFFICIAL,
      citation: act(5),
    },
  ],
}

const RECORDS_APPEAL_OF: LinkKind = {
  key: XX_RECORDS_APPEAL_OF,
  label: 'Appeal of',
  shape: 'child',
  from: 'appeal',
  to: 'records_request',
  targetsMove: true,
  mayReopen: true,
}

const RECORDS_APPEAL_ROUTE: AppealRoute = {
  key: XX_RECORDS_APPEAL,
  label: 'Appeal to the records supervisor',
  from: { transitions: ['deny', 'deemed_denied'] },
  lifecycle: XX_RECORDS_APPEAL,
  linkKind: XX_RECORDS_APPEAL_OF,
  openWith: 'file',
  node: null,
  windowRuleKey: null,
  citation: act(5),
}

export function recordsVocabularyWith(rules: readonly ClockRule[]): StatePack {
  const base = XX_PACK.manifest
  const keys = new Set(rules.map((r) => r.key))
  const all = [...base.rules.filter((r) => !keys.has(r.key)), ...rules]
  return xxPackWith({
    manifest: { rules: all },
    pack: {
      ruleAreas: [{ title: 'All rules', rules: all }],
      countingProfiles: { [XX_RECORDS_CALENDAR]: XX_RECORDS_CALENDAR_POLICY },
    },
  })
}

export const XX_RECORDS_VOCABULARY: StatePack = recordsVocabularyWith([XX_RTK_RESPONSE_DAYS])

function recordsReopening(): StatePack {
  const base = XX_PACK.manifest
  const all = [...base.rules, XX_RTK_RESPONSE_DAYS, ...PROMPTLY_RULES]
  const lifecycles = (base.lifecycles ?? []).filter((l) => l.caseKind !== 'records_request')
  return xxPackWith({
    manifest: {
      rules: all,
      lifecycles: [...lifecycles, XX_RECORDS_REQUEST_MA, XX_RECORDS_APPEAL_LIFECYCLE],
      linkKinds: [...(base.linkKinds ?? []), RECORDS_APPEAL_OF],
      events: [
        ...(base.events ?? []),
        { key: XX_REQUEST_REOPENED, label: 'Records request reopened on an order' },
      ],
    },
    pack: {
      ruleAreas: [{ title: 'All rules', rules: all }],
      countingProfiles: { [XX_RECORDS_CALENDAR]: XX_RECORDS_CALENDAR_POLICY },
      appealRoutes: [...XX_PACK.appealRoutes, RECORDS_APPEAL_ROUTE],
    },
  })
}

export const XX_RECORDS_REOPENING: StatePack = recordsReopening()
