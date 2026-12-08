import { ActionForm } from '@/components/ActionForm'
import { SelectField } from '@/components/staff/fields'
import type { NoHearingDecisionForm } from '@/features/hearings/applicationPanel'
import { DecisionFields } from '../../boards/hearings/DecisionFields'
import { recordDecisionWithoutHearingAction } from '../../boards/hearings/decisionActions'

export function NoHearingDecision({
  applicationId,
  form,
}: {
  applicationId: string
  form: NoHearingDecisionForm
}) {
  return (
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
      <input type="hidden" name="applicationId" value={applicationId} />
      <SelectField
        label="Meeting"
        name="meetingId"
        options={form.meetings.map((m): [string, string] => [m.id, m.text])}
      />
      <DecisionFields
        seated={form.seatedMembers}
        today={form.today}
        offerFinalApproval={form.offerFinalApproval}
        significance={form.significanceQuestion ?? null}
        {...(form.vote === undefined ? {} : { vote: form.vote })}
      />
    </ActionForm>
  )
}
