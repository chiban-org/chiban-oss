import type { CaseKind } from '@/features/lifecycle/caseRef'
import type { ReservedEvent } from '@/features/packs/schema/lifecycle'
import {
  APPLICATION_EVENT_ALIASES,
  APPLICATION_EVENT_LABELS,
  APPLICATION_EVENTS,
} from './applicationEvents'

const APPLICATION_FEATURE_EVENTS = [
  'board_vote',
  'final_action_taken',
  'regional_impact_notice_mailed',
  'acceptance_meeting_set',
  'hearing_held',
  'final_approval',
  'final_written_approval',
  'decision_filed',
  'rehearing_vote',
  'administrative_decision',
  'review_hearing_scheduled',
  'project_final_approval',
] as const

export const ENGINE_EVENTS: Readonly<Record<CaseKind, readonly string[]>> = {
  application: [...APPLICATION_EVENTS, ...APPLICATION_FEATURE_EVENTS],
  enforcement_case: ['cure_notice_sent'],
  enforcement_order: ['order_served', 'judgment_entered'],
  citation: [
    'citation_issued',
    'citation_hearing_scheduled',
    'final_order_entered',
    'citation_responded',
  ],
  inspection: [],
  records_request: ['rtk_request_received', 'rtk_time_statement'],
  appeal: [],
  project_case: ['project_final_approval'],
  town_case: [],
  recorded_instrument: [],
}

export const ENGINE_FEATURE_EVENTS: readonly string[] = [
  ...APPLICATION_FEATURE_EVENTS,
  'rtk_time_statement',
]

export const ENGINE_EVENT_ALIASES: Readonly<
  Partial<Record<CaseKind, Readonly<Partial<Record<ReservedEvent, string>>>>>
> = {
  application: APPLICATION_EVENT_ALIASES,
  citation: { received: 'citation_issued' },
  records_request: { received: 'rtk_request_received' },
}

export const ENGINE_EVENT_LABELS: Readonly<Record<string, string>> = {
  ...APPLICATION_EVENT_LABELS,
  citation_responded: 'Citation response recorded',
}

export function engineEventOwner(key: string): CaseKind | null {
  const found = Object.entries(ENGINE_EVENTS).find(([, keys]) => keys.includes(key))
  return found === undefined ? null : (found[0] as CaseKind)
}

export function isEngineEvent(key: string): boolean {
  return engineEventOwner(key) !== null
}

function aliasesOf(kind: CaseKind): [string, string | undefined][] {
  return Object.entries(ENGINE_EVENT_ALIASES).flatMap(([k, aliases]) =>
    k === kind ? Object.entries(aliases) : [],
  )
}

export function withKindAliases(kind: CaseKind, reserved: readonly string[]): string[] {
  const aliases = aliasesOf(kind)
  return reserved.flatMap((key) => {
    const alias = aliases.find(([k]) => k === key)?.[1]
    return alias === undefined ? [key] : [key, alias]
  })
}
