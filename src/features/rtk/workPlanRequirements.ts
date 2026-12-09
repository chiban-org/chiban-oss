import { dueText } from '@/features/clocks/clockDue'
import { isRequestOpen } from '@/features/rtk/requestStatus'
import { formatCivilDate } from '@/lib/formatDate'
import type {
  PlanApproval,
  RequestPlanInput,
  RequirementGroup,
  RequirementRow,
} from './workPlanTypes'

export function isPending(a: PlanApproval): boolean {
  return !a.revoked && a.releasedIn === null
}

export function firstResponseDetail(
  request: Pick<RequestPlanInput['request'], 'timeliness'>,
): string {
  const t = request.timeliness
  switch (t.kind) {
    case 'responded_late':
      return `Sent late: due ${formatCivilDate(t.dueOn)}, sent ${formatCivilDate(t.respondedOn)}.`
    case 'responded_on_time':
      return `Sent on time, ${formatCivilDate(t.respondedOn)}.`
    case 'overdue':
      return `Due ${formatCivilDate(t.dueOn)}. It is late.`
    case 'due_today':
      return 'Due today.'
    case 'running':
      return `Due ${formatCivilDate(t.dueOn)}.`
    case 'responded_undated':
      return `Sent ${formatCivilDate(t.respondedOn)}.`
    case 'no_fixed_date':
      return `${dueText({ currentDue: null, targetDue: t.targetDue }, formatCivilDate)}.`
  }
}

function firstResponseGroup(request: RequestPlanInput['request']): RequirementGroup {
  const done = request.firstResponseOn !== null
  return {
    key: 'first_response',
    title: 'First response',
    items: [
      {
        key: 'first_response',
        done,
        label: 'First response sent',
        detail: firstResponseDetail(request),
        anchor: done ? 'first-response' : 'do-this-now',
      },
    ],
  }
}

function denialGroup(request: RequestPlanInput['request']): RequirementGroup {
  return {
    key: 'denial',
    title: 'Before a denial',
    items: [
      {
        key: 'withheld',
        done: request.withholdings > 0,
        label: 'A withheld record with its exemption and explanation',
        detail: 'A denial names the exemption and explains how it applies to each record withheld.',
        anchor: 'withholdings',
      },
    ],
  }
}

function releaseGroup(input: RequestPlanInput): RequirementGroup {
  const pending = input.approvals.filter(isPending)
  const standing = input.approvals.filter((a) => !a.revoked)
  const allReleased = standing.length > 0 && standing.every((a) => a.releasedIn !== null)
  const items: RequirementRow[] = [
    {
      key: 'approved',
      done: pending.length > 0 || allReleased,
      label: 'Each version approved for this request',
      detail: 'Only a version approved for this request, or for the public, can be released.',
      anchor: 'do-this-now',
    },
    {
      key: 'cited',
      done: standing.length > 0 && standing.every((a) => !a.redacted || a.cited),
      label: 'Each redacted copy has its exemptions drawn',
      detail: 'A redacted copy is released only when each box carries its exemption.',
      anchor: 'do-this-now',
    },
  ]
  return { key: 'release', title: 'Before records are released', items }
}

export function requirementGroups(input: RequestPlanInput): RequirementGroup[] {
  const { stage } = input.request
  const groups = [firstResponseGroup(input.request)]
  if (stage === 'unanswered' || stage === 'time_stated') groups.push(denialGroup(input.request))
  if (isRequestOpen(input.request)) groups.push(releaseGroup(input))
  return groups
}
