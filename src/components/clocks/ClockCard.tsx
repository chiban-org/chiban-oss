import type { ReactNode } from 'react'
import { StatusChip } from '@/components/StatusChip'
import { DescriptionList } from '@/components/ui/description-list'
import { adjustmentKindLabel } from '@/features/clocks/adjustmentKinds'
import { dueText, NO_FIXED_DATE } from '@/features/clocks/clockDue'
import type { ClockExplanation } from '@/features/clocks/explainClock'
import { formatCivilDate, humanizeIsoDates } from '@/lib/formatDate'
import { daysBetween } from '@/types/civilDate'

const WHOSE: Record<ClockExplanation['whose'], string> = {
  official: 'Town staff',
  board: 'Board',
  applicant: 'Applicant',
  third_party: 'Third party',
}

const SUPERSEDED_LABELS: Readonly<Record<string, string>> = {
  cancelled_by_event: 'Replaced by a later step',
  decided_without_hearing: 'Ended when the board decided',
  meeting_calendar_changed: 'Replaced when the meeting changed',
  acceptance_meeting_changed: 'Replaced when the acceptance meeting changed',
  regional_impact_determined: 'Replaced by the regional impact determination',
  determination_recorded: 'Replaced when a determination was recorded',
  later_certified_notice: 'Replaced by a later notice',
}

function supersededLabel(reason: string | null): string {
  if (reason === null) return 'Replaced'
  if (reason.startsWith('rule_change:')) return 'Superseded by a rule change'
  return SUPERSEDED_LABELS[reason] ?? 'Replaced'
}

function plural(n: number): string {
  return n === 1 ? 'day' : 'days'
}

function metChip(clock: ClockExplanation) {
  const due = clock.currentDue
  const late = clock.metOn === null || due === null ? 0 : daysBetween(due.value, clock.metOn)
  return late > 0 ? (
    <StatusChip status="overdue" label={`Met late, ${late} ${plural(late)} after the due date`} />
  ) : (
    <StatusChip status="passed" label="Met" />
  )
}

function statusChip(clock: ClockExplanation) {
  const remaining = clock.daysRemaining
  const days = Math.abs(remaining ?? 0)
  switch (clock.status) {
    case 'overdue':
      return <StatusChip status="overdue" label={`Overdue by ${days} ${plural(days)}`} />
    case 'met':
      return metChip(clock)
    case 'lapsed':
      return <StatusChip status="failed" label="Lapsed" />
    case 'superseded':
      return <StatusChip status="neutral" label={supersededLabel(clock.supersededReason)} />
    case 'stopped':
      return <StatusChip status="neutral" label="Stopped" />
    case 'running':
      if (remaining === null) return <StatusChip status="neutral" label={NO_FIXED_DATE} />
      return (
        <StatusChip
          status={remaining < 0 ? 'overdue' : 'neutral'}
          label={
            remaining < 0
              ? `Past due by ${days} ${plural(days)}`
              : `${days} ${plural(days)} remaining`
          }
        />
      )
  }
}

function dueNote(clock: ClockExplanation): string | null {
  if (clock.currentDue === null) return null
  const { source, replaced } = clock.currentDue
  if (source === 'manual_override' && replaced !== null)
    return `Adjusted from ${formatCivilDate(replaced.value)}.`
  if (source === 'town_setting' && replaced !== null) {
    return `Town setting. The pack default would be ${formatCivilDate(replaced.value)}.`
  }
  if (source === 'town_setting') return 'Town setting.'
  return null
}

function dueRow(clock: ClockExplanation) {
  return { currentDue: clock.currentDue?.value ?? null, targetDue: clock.targetDue }
}

const COLLAPSED: readonly ClockExplanation['status'][] = ['met', 'stopped', 'superseded']

type ClockProps = { clock: ClockExplanation & { clockId: string } }

type CardProps = ClockProps & { collapsed?: boolean; children?: ReactNode }

function Citation({ clock }: ClockProps) {
  return clock.citation.url === null ? (
    clock.citation.label
  ) : (
    <a href={clock.citation.url}>{clock.citation.label}</a>
  )
}

function ClockDetails({ clock }: ClockProps) {
  const note = dueNote(clock)
  return (
    <>
      <DescriptionList
        labelWidth="narrow"
        className="mt-3 text-sm"
        items={[
          { label: 'Starts', value: `${clock.startEvent} on ${formatCivilDate(clock.startDate)}` },
          { label: 'Counting', value: humanizeIsoDates(clock.countingMethod) },
          {
            label: 'Due',
            value: (
              <>
                <strong>{dueText(dueRow(clock), formatCivilDate)}</strong>
                {note === null ? null : ` ${note}`}
                {clock.rolledFrom === null
                  ? null
                  : ` Rolled forward from ${formatCivilDate(clock.rolledFrom)}.`}
              </>
            ),
          },
          { label: 'Who acts', value: WHOSE[clock.whose] },
          { label: 'If missed', value: clock.consequence },
          { label: 'Extension', value: clock.extensionPolicy },
        ]}
      />
      {clock.adjustments.length === 0 ? null : (
        <ul className="mt-3 list-disc pl-5 text-sm">
          {clock.adjustments.map((a) => (
            <li key={`${a.kind}-${a.at.toISOString()}`}>
              {`${adjustmentKindLabel(a.kind)}${a.days === null ? '' : `, ${a.days} ${plural(a.days)}`}${a.newDue === null ? '' : `, new due date ${formatCivilDate(a.newDue)}`}. ${a.reason}`}
              {a.legalAuthority === null
                ? null
                : ` Authority: ${a.legalAuthority.citation}. ${a.legalAuthority.explanation}`}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function CollapsedClock({ clock, children }: CardProps) {
  return (
    <article className="record-item" aria-label={clock.ruleLabel} data-collapsed="">
      <details>
        <summary className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 font-normal text-ink">
          <span className="font-semibold">{clock.ruleLabel}</span>
          {statusChip(clock)}
          <span className="text-sm text-muted-foreground">
            {clock.currentDue === null
              ? dueText(dueRow(clock), formatCivilDate)
              : `Due ${formatCivilDate(clock.currentDue.value)}`}
          </span>
        </summary>
        <p className="m-0 text-sm text-muted-foreground">
          <Citation clock={clock} />
        </p>
        <ClockDetails clock={clock} />
        {children}
      </details>
    </article>
  )
}

export function ClockCard({ clock, collapsed = false, children }: CardProps) {
  if (collapsed || COLLAPSED.includes(clock.status)) {
    return <CollapsedClock clock={clock}>{children}</CollapsedClock>
  }
  return (
    <article className="record-item" aria-label={clock.ruleLabel}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="m-0 text-base font-semibold">{clock.ruleLabel}</h3>
        {statusChip(clock)}
      </div>
      <p className="m-0 mt-1 text-sm text-muted-foreground">
        <Citation clock={clock} />
      </p>
      <ClockDetails clock={clock} />
      {children}
    </article>
  )
}
