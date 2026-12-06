import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type { CoreState } from '@/features/applications/states'
import { computeDue } from '@/features/clocks/computeDue'
import { START_EVENT_LABELS } from '@/features/clocks/explainClock'
import { computeMeetingBoundDue, meetingBoundSpec } from '@/features/clocks/meetingBound'
import {
  hearingDependentRulesForEvent,
  resolveRuleLength,
  rulesForEvent,
} from '@/features/clocks/ruleEngine'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import { effectiveBindings } from '@/features/config/bindings'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import { APPLICATION_EVENTS } from '@/features/lifecycle/events/applicationEvents'
import { channelsLedBy, noticeLeadInput } from '@/features/notices/requirementPlan'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import type { PreviewInput, WorkflowPreviewStep } from '@/features/workflow/previewWorkflow'
import type { CivilDate } from '@/types/civilDate'

const START_EVENTS: readonly string[] = Object.keys(START_EVENT_LABELS)

const PREVIEW_EVENTS: readonly string[] = [
  ...START_EVENTS,
  ...APPLICATION_EVENTS.filter((e) => !START_EVENTS.includes(e)),
]

export type Dates = PreviewInput['sampleDates']

function eventPlacement(
  event: ClockRule['startEvent'],
  dates: Dates,
): { state: CoreState; on: CivilDate } | null {
  const accepted = dates.accepted ?? dates.received
  const meeting = dates.meeting ?? accepted
  switch (event) {
    case 'application_received':
      return { state: 'submitted', on: dates.received }
    case 'acceptance_meeting_set':
      return { state: 'submitted', on: meeting }
    case 'application_completed':
    case 'application_accepted':
      return { state: 'under_review', on: accepted }
    case 'hearing_held':
      return { state: 'under_review', on: meeting }
    case 'permit_issued':
      return { state: 'issued', on: accepted }
    case 'regional_impact_notice_mailed':
      return { state: 'under_review', on: accepted }
    case 'recommendation_made':
    case 'commission_tie_vote':
    case 'legislative_review_requested':
      return { state: 'under_review', on: meeting }
    case 'administrative_decision':
    case 'board_vote':
    case 'decision_filed':
    case 'final_approval':
    case 'final_written_approval':
    case 'rehearing_vote':
    case 'project_final_approval':
    case 'final_action_taken':
      return { state: 'decided', on: meeting }
    case 'order_served':
    case 'cure_notice_sent':
    case 'judgment_entered':
    case 'citation_issued':
    case 'citation_hearing_scheduled':
    case 'final_order_entered':
    case 'rtk_request_received':
    case 'rtk_time_statement':
    case 'review_hearing_scheduled':
    default:
      return null
  }
}

function dueOf(
  rule: ClockRule,
  facts: ProjectFacts,
  start: CivilDate,
  dates: Dates,
  calendar: TownCalendar,
): CivilDate {
  const pack = loadPack()
  const settingKey = 'fromSetting' in rule.length ? rule.length.fromSetting : null
  const setting = settingKey === null ? null : ruleByKey(pack, settingKey)
  const length = resolveRuleLength(rule, facts, setting, undefined)
  const spec = meetingBoundSpec(rule, pack)
  if (spec !== null) {
    return computeMeetingBoundDue({
      start,
      days: length.value,
      noticeLeadDays: spec.noticeLeadDays,
      nextRegularMeetingOnOrAfter: dates.meeting ?? null,
    }).due
  }
  return computeDue(
    noticeLeadInput(
      rule,
      { unit: length.unit, value: length.value },
      { on: start, calendar },
      channelsLedBy(rule.key),
    ),
  ).due
}

export function clocksFor(
  body: ApplicationTypeBody,
  facts: ProjectFacts,
  dates: Dates,
  calendar: TownCalendar,
) {
  const pack = loadPack()
  const bound = new Set(effectiveBindings(body, pack))
  const byState = new Map<CoreState, WorkflowPreviewStep['clocks']>()
  for (const event of PREVIEW_EVENTS) {
    const eventFacts: ProjectFacts =
      event === 'board_vote' ? { ...facts, outcome: 'approved' } : facts
    const placed = eventPlacement(event, dates)
    if (placed === null) continue
    const { state, on } = placed
    const rules = [
      ...rulesForEvent(pack.rules, event, bound, eventFacts),
      ...hearingDependentRulesForEvent(pack.rules, event, bound, eventFacts),
    ]
    for (const rule of rules) {
      const list = byState.get(state) ?? []
      list.push({
        ruleKey: rule.key,
        label: rule.label,
        due: dueOf(rule, facts, on, dates, calendar),
        consequence: rule.consequence.text,
      })
      byState.set(state, list)
    }
  }
  return byState
}
