import Link from 'next/link'
import { ActionForm } from '@/components/ActionForm'
import { StatusChip } from '@/components/StatusChip'
import { SelectField } from '@/components/staff/fields'
import { type MeetingDeadline, meetingOptionText } from '@/features/applications/meetingDeadline'
import type { ApplicationHearingsPanel } from '@/features/hearings/applicationPanel'
import { reviewChipStatus, reviewStatusLabel } from '@/features/reviews/statusLabels'
import { formatCivilDate } from '@/lib/formatDate'
import { routeToTrcAction, scheduleHearingAction } from '../../boards/hearings/actions'
import { DecisionFields } from '../../boards/hearings/DecisionFields'
import { recordDecisionWithoutHearingAction } from '../../boards/hearings/decisionActions'
import { moveHearingAction } from './hearingMoveActions'

export function HearingsPanel({
  data,
  deadline = null,
}: {
  data: ApplicationHearingsPanel | null
  deadline?: MeetingDeadline | null
}) {
  if (data === null) return null
  return (
    <section aria-label="Hearings and decisions" id="hearings">
      <h2>Hearings and decisions</h2>
      {data.hearings.length === 0 ? <p>No hearing is scheduled yet.</p> : null}
      <ul className="list-none space-y-1 p-0">
        {data.hearings.map((h) => (
          <li key={h.id}>
            <Link href={`/staff/boards/hearings/${h.id}`}>{h.text}</Link>
          </li>
        ))}
        {data.decisions.map((d) => (
          <li key={d.id}>
            <Link href={`/staff/boards/decisions/${d.id}`}>{`Decision: ${d.text}`}</Link>
          </li>
        ))}
      </ul>
      {data.canSchedule ? (
        <details>
          <summary>Schedule a hearing</summary>
          <ActionForm
            action={scheduleHearingAction}
            submitLabel="Schedule hearing"
            className="max-w-md"
          >
            <input type="hidden" name="applicationId" value={data.applicationId} />
            <SelectField
              label="Meeting"
              name="meetingId"
              options={data.scheduleMeetings.map((m): [string, string] => [
                m.id,
                meetingOptionText(m, deadline),
              ])}
            />
            <SelectField label="Kind" name="kind" options={data.scheduleKinds} />
          </ActionForm>
        </details>
      ) : null}
      {data.canRecord && data.hearings.length > 0 && data.scheduleMeetings.length > 0 ? (
        <details>
          <summary>Move a hearing to another meeting</summary>
          <ActionForm action={moveHearingAction} submitLabel="Move hearing" className="max-w-md">
            <SelectField
              label="Hearing"
              name="hearingId"
              options={data.hearings.map((h): [string, string] => [h.id, h.text])}
            />
            <SelectField
              label="New meeting"
              name="toMeetingId"
              options={data.scheduleMeetings.map((m): [string, string] => [m.id, m.text])}
            />
          </ActionForm>
        </details>
      ) : null}
      {data.noHearing ? (
        <details>
          <summary>Record a decision without a hearing</summary>
          <ActionForm
            action={recordDecisionWithoutHearingAction}
            submitLabel="Record decision"
            confirm={{
              title: "Record the board's decision?",
              body: 'The outcome, votes and findings become the decision of record for this application.',
              confirmLabel: 'Record decision',
              tone: 'default',
            }}
            variant="default"
            className="max-w-2xl"
          >
            <input type="hidden" name="applicationId" value={data.applicationId} />
            <SelectField
              label="Meeting"
              name="meetingId"
              options={data.noHearing.meetings.map((m): [string, string] => [m.id, m.text])}
            />
            <DecisionFields
              seated={data.noHearing.seatedMembers}
              today={data.noHearing.today}
              offerFinalApproval={data.noHearing.offerFinalApproval}
              significance={data.noHearing.significanceQuestion ?? null}
            />
          </ActionForm>
        </details>
      ) : null}
      <div className="space-y-2">
        <h3>Technical Review Committee</h3>
        {data.trc.length === 0 ? <p>No departments have been asked to review.</p> : null}
        {data.trc.length === 0 ? null : (
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th scope="col">Department</th>
                <th scope="col">Reviewer</th>
                <th scope="col">Status</th>
                <th scope="col">Comments due</th>
              </tr>
            </thead>
            <tbody>
              {data.trc.map((d) => (
                <tr key={d.departmentKey}>
                  <td>{d.departmentLabel}</td>
                  <td>{d.reviewerName}</td>
                  <td>
                    <StatusChip
                      status={reviewChipStatus(d.status, d.overdue)}
                      label={
                        d.overdue
                          ? `${reviewStatusLabel(d.status)}, overdue`
                          : reviewStatusLabel(d.status)
                      }
                    />
                  </td>
                  <td>{d.commentDue === null ? 'Not set' : formatCivilDate(d.commentDue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {data.canRoute ? (
          <ActionForm action={routeToTrcAction} submitLabel="Send to review departments">
            <input type="hidden" name="applicationId" value={data.applicationId} />
          </ActionForm>
        ) : null}
      </div>
    </section>
  )
}
