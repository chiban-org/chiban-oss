import { NO_FIXED_DATE } from '@/features/clocks/clockDue'
import type { SubjectDue } from '@/features/clocks/subjectDue'
import type { CaseDetail } from '@/features/enforcement/caseDetail'
import { penaltyRangeLines } from '@/features/enforcement/penaltyExposure'
import { actorLabel } from '@/features/enforcement/workPlan'
import type { CaseWorkPlan } from '@/features/enforcement/workPlanTypes'
import { responseDateOf, responseLabel } from '@/features/rtk/labels'
import { requestStatusLabel } from '@/features/rtk/requestStatus'
import type { RtkRequestView } from '@/features/rtk/requests'
import { RESPONDED_KINDS } from '@/features/rtk/timeliness'
import { duePhrase, requestDue } from '@/features/rtk/workPlan'
import { firstResponseDetail } from '@/features/rtk/workPlanRequirements'
import { formatCivilDate } from '@/lib/formatDate'
import { formatCents } from '@/lib/money'

export function planRows(plan: CaseWorkPlan): string[][] {
  const now = plan.now
  return [
    ['Summary', plan.sentence],
    now === null
      ? ['Now', 'none']
      : [
          'Now',
          now.task,
          now.ask,
          actorLabel(now, null),
          now.note ?? 'none',
          ...now.warnings.map((warning) => warning.text),
        ],
    plan.due === null
      ? ['Due', 'none']
      : ['Due', plan.due.label, plan.due.date, String(plan.due.daysLeft)],
    ...plan.groups.flatMap((group) =>
      group.rows.map((row) => [group.title, row.label, row.done ? 'done' : 'open', row.detail]),
    ),
    ['Held', plan.heldNote ?? 'none'],
  ]
}

export function exposureRows(detail: CaseDetail): string[][] {
  const { exposure } = detail
  if (exposure === null) return [['Exposure', 'none']]
  const common = [exposure.label, exposure.fromDate ?? 'none', String(exposure.days)]
  if (exposure.kind === 'computed') {
    return [['Exposure', ...common, formatCents(exposure.cents)]]
  }
  return [['Exposure', ...common], ...penaltyRangeLines(exposure).map((line) => ['Range', line])]
}

function responseDateText(view: RtkRequestView): string {
  const on = responseDateOf(view)
  return on === null ? 'none' : formatCivilDate(on)
}

function responseDueRows(due: SubjectDue | null): string[][] {
  if (due === null) return [['Response due', NO_FIXED_DATE]]
  return [
    ['Response due', formatCivilDate(due.due), due.countingMethod],
    ['Rolled from', due.rolledFrom === null ? 'none' : formatCivilDate(due.rolledFrom)],
    ['If missed', due.consequence],
  ]
}

export function requestRows(view: RtkRequestView): string[][] {
  const due = requestDue({ ...view, withholdings: view.withholdings.length })
  return [
    ['Number', view.number],
    ['Received', formatCivilDate(view.receivedOn)],
    ...responseDueRows(view.responseDue),
    ['Due phrase', due === null ? 'none' : duePhrase(due)],
    ['Status', requestStatusLabel(view)],
    ['Response', responseLabel(view.firstResponseKind) ?? 'none', responseDateText(view)],
    [
      'Timeliness',
      RESPONDED_KINDS.includes(view.timeliness.kind) ? firstResponseDetail(view) : 'none',
    ],
    [
      'Acknowledged on',
      view.acknowledgedOn === null ? 'none' : formatCivilDate(view.acknowledgedOn),
    ],
    view.statedDue === null
      ? ['Stated due', 'none']
      : [
          'Stated due',
          formatCivilDate(view.statedDue.due),
          view.statedDue.countingMethod,
          view.statedDue.consequence,
        ],
    ...view.timeStatements.map((statement) => [
      'Time statement',
      formatCivilDate(statement.statedOn),
      formatCivilDate(statement.statedDate),
      statement.delayReason,
    ]),
  ]
}
