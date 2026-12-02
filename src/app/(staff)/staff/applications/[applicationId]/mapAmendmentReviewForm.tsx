import { ActionForm } from '@/components/ActionForm'
import { SelectField, TextField } from '@/components/staff/fields'
import { recordReviewRequestAction } from './mapAmendmentReviewActions'

const REQUESTERS: readonly (readonly [string, string])[] = [
  ['aggrieved_person', 'A person who disagrees with the recommendation'],
  ['legislative_body', 'The legislative body, by its own notice'],
]

export function ReviewRequestForm({
  applicationId,
  today,
}: {
  applicationId: string
  today: string
}) {
  return (
    <ActionForm
      action={recordReviewRequestAction}
      submitLabel="Record the review request"
      className="max-w-md"
    >
      <input type="hidden" name="applicationId" value={applicationId} />
      <TextField
        label="Date filed with the commission"
        name="filedOn"
        type="date"
        defaultValue={today}
        max={today}
        required
      />
      <SelectField label="Asked for by" name="requestedBy" required options={REQUESTERS} />
      <TextField label="Name of the person who asked" name="requesterName" required />
    </ActionForm>
  )
}
