import type { CaseDetail } from '@/features/enforcement/caseDetail'
import { penaltyRangeLines } from '@/features/enforcement/penaltyExposure'
import { actorLabel } from '@/features/enforcement/workPlan'
import type { CaseWorkPlan } from '@/features/enforcement/workPlanTypes'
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
