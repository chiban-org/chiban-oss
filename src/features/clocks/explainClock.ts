import type { clockAdjustments, clocks } from '@/db/schema'
import { adjustmentAllowed } from '@/features/clocks/adjustmentKinds'
import { dueOf } from '@/features/clocks/clockDue'
import type { Sourced } from '@/features/fees/sourced'
import { APPLICATION_EVENT_LABELS } from '@/features/lifecycle/events/applicationEvents'
import { loadPack } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import { rehearingWords } from '@/features/packs/vocabulary'
import { type CivilDate, daysBetween } from '@/types/civilDate'

function packEventLabel(key: string): string | undefined {
  return loadPack().events?.find((e) => e.key === key)?.label
}

type ClockRow = typeof clocks.$inferSelect
type AdjustmentRow = typeof clockAdjustments.$inferSelect

export const START_EVENT_LABELS: Record<string, string> = {
  application_received: 'Application received',
  application_completed: 'Application completed',
  permit_issued: 'Permit issued',
  regional_impact_notice_mailed: 'Regional impact notice mailed',
  acceptance_meeting_set: 'Meeting set',
  application_accepted: 'Application accepted as complete',
  hearing_held: 'Hearing held',
  final_approval: 'Final approval',
  final_written_approval: 'Final written approval',
  board_vote: 'Board vote',
  decision_filed: 'Decision filed',
  get rehearing_vote() {
    return `${rehearingWords().capitalised} vote`
  },
  project_final_approval: 'Final municipal approval of the project',
  administrative_decision: 'Administrative decision',
  order_served: 'Order served',
  cure_notice_sent: 'Cure notice sent',
  judgment_entered: 'Judgment entered',
  citation_issued: 'Citation issued',
  citation_hearing_scheduled: 'Citation hearing scheduled',
  final_order_entered: 'Final order entered',
  rtk_request_received: 'Request received',
  rtk_time_statement: 'Time statement made',
  recommendation_made: 'Recommendation made',
  commission_tie_vote: 'Commission tie vote',
  legislative_review_requested: 'Review by the legislative body requested',
  final_action_taken: 'Final action taken',
  review_hearing_scheduled: 'Review hearing scheduled',
}

export const RECORDED_EVENT_LABELS: Record<string, string> = {
  review_recorded: 'Review recorded',
  restriction_amended: 'Restriction amended',
}

export interface ClockExplanation {
  ruleLabel: string
  citation: { label: string; url: string | null }
  ruleKey: string
  ruleVersion: number
  packVersion: string
  startEvent: string
  startDate: CivilDate
  countingMethod: string
  computedDue: CivilDate | null
  currentDue: Sourced<CivilDate> | null
  targetDue: CivilDate | null
  rolledFrom: CivilDate | null
  adjustments: {
    kind: string
    days: number | null
    newDue: CivilDate | null
    reason: string
    legalAuthority: { citation: string; explanation: string } | null
    by: string
    at: Date
  }[]
  consequence: string
  consequenceKind: ClockRule['consequence']['kind']
  whose: ClockRule['whose']
  extensionPolicy: string
  allowedAdjustments: AdjustmentKind[]
  status: ClockRow['status']
  supersededReason: string | null
  metOn: CivilDate | null
  daysRemaining: number | null
}

export type AdjustmentKind = 'extension' | 'waiver' | 'statutory_exception'

export function allowedAdjustmentKinds(rule: ClockRule): AdjustmentKind[] {
  const offered: AdjustmentKind[] = [
    ...(rule.extension.allowed ? (['extension'] as const) : []),
    ...(rule.waivable ? (['waiver'] as const) : []),
    'statutory_exception',
  ]
  return offered.filter((kind) => adjustmentAllowed(rule, kind))
}

export function extensionPolicyText(rule: ClockRule): string {
  if (!rule.extension.allowed) return rule.extension.note
  if (rule.extension.by === 'applicant_consent')
    return 'May be extended with the applicant’s consent.'
  if (rule.extension.by === 'board_good_cause')
    return 'May be extended by the board for good cause.'
  return 'May be extended by renewal.'
}

function currentDueOf(clock: ClockRow, adjusted: boolean): Sourced<CivilDate> | null {
  const due = dueOf(clock)
  if (due === null) return null
  if (adjusted) {
    return {
      value: due,
      source: 'manual_override',
      replaced: { value: clock.computedDue as CivilDate, source: clock.source },
    }
  }
  return {
    value: due,
    source: clock.source,
    replaced:
      clock.source === 'town_setting' && clock.replacedDue !== null
        ? { value: clock.replacedDue as CivilDate, source: 'pack_rule' }
        : null,
  }
}

export function explainClock(
  clock: ClockRow,
  adjustments: AdjustmentRow[],
  rule: ClockRule,
  today: CivilDate,
): ClockExplanation {
  const live = adjustments.filter((a) => a.supersededBy === null)
  return {
    ruleLabel: rule.label,
    citation: rule.citation,
    ruleKey: clock.ruleKey,
    ruleVersion: clock.ruleVersion,
    packVersion: clock.packVersion,
    startEvent:
      START_EVENT_LABELS[clock.startEvent] ??
      APPLICATION_EVENT_LABELS[clock.startEvent] ??
      RECORDED_EVENT_LABELS[clock.startEvent] ??
      packEventLabel(clock.startEvent) ??
      clock.startEvent,
    startDate: clock.startDate as CivilDate,
    countingMethod: clock.countingMethod,
    computedDue: clock.computedDue as CivilDate | null,
    targetDue: clock.targetDue as CivilDate | null,
    currentDue: currentDueOf(
      clock,
      live.some((a) => a.newDue !== null),
    ),
    rolledFrom: clock.rolledFrom as CivilDate | null,
    adjustments: live.map((a) => ({
      kind: a.kind,
      days: a.days,
      newDue: a.newDue as CivilDate | null,
      reason: a.reason,
      legalAuthority: a.legalAuthority as { citation: string; explanation: string } | null,
      by: a.createdBy,
      at: a.createdAt,
    })),
    consequence: rule.consequence.text,
    consequenceKind: rule.consequence.kind,
    whose: rule.whose,
    extensionPolicy: extensionPolicyText(rule),
    allowedAdjustments: allowedAdjustmentKinds(rule).filter(
      (kind) => clock.currentDue !== null || kind === 'waiver',
    ),
    status: clock.status,
    supersededReason: clock.supersededReason,
    metOn: clock.metOn as CivilDate | null,
    daysRemaining:
      clock.currentDue === null ? null : daysBetween(today, clock.currentDue as CivilDate),
  }
}
