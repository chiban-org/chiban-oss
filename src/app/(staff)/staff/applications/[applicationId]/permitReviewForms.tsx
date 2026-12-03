import { ActionForm } from '@/components/ActionForm'
import { AreaField, DateField, SelectField, TextField } from '@/components/staff/fields'
import type { PermitReviewPanelData } from '@/features/permitReview/panelData'
import { formatCivilDate } from '@/lib/formatDate'
import {
  recordCompliantReviewAction,
  recordConditionsSatisfiedAction,
  recordNonCompliantReviewAction,
} from './permitReviewActions'

type Choices = readonly (readonly [string, string])[]

export function documentChoices(data: PermitReviewPanelData, empty: string): Choices {
  return [['', empty], ...data.documents.map((d): readonly [string, string] => [d.id, d.label])]
}

export function meetingChoices(data: PermitReviewPanelData): Choices {
  return [
    ['', 'Choose the meeting'],
    ...data.meetings.map((m): readonly [string, string] => [m.id, formatCivilDate(m.date)]),
  ]
}

function PeriodFields({ data, clockId }: { data: PermitReviewPanelData; clockId: string }) {
  return (
    <>
      <input type="hidden" name="applicationId" value={data.applicationId} />
      <input type="hidden" name="expectedClockId" value={clockId} />
    </>
  )
}

export function ReviewForms({ data, clockId }: { data: PermitReviewPanelData; clockId: string }) {
  return (
    <>
      <ActionForm
        action={recordCompliantReviewAction}
        submitLabel="Record a compliant review"
        className="max-w-md"
      >
        <PeriodFields data={data} clockId={clockId} />
        <DateField label="Date of the review" name="reviewedOn" today={data.today} />
      </ActionForm>
      <ActionForm
        action={recordNonCompliantReviewAction}
        submitLabel="Record the non-compliance report"
        variant="outline"
        className="max-w-md"
      >
        <PeriodFields data={data} clockId={clockId} />
        <DateField label="Date of the review" name="reviewedOn" today={data.today} />
        <AreaField label="What does not comply" name="noncompliance" required />
        <SelectField
          label="Report"
          name="reportDocumentId"
          required
          options={documentChoices(data, 'Choose the report')}
        />
        <DateField
          label="Date the report reached the board chair"
          name="reportedOn"
          today={data.today}
        />
        <DateField
          label="Date the landowner received a copy"
          name="landownerCopiedOn"
          today={data.today}
        />
      </ActionForm>
      <ActionForm
        action={recordConditionsSatisfiedAction}
        submitLabel="Record the conditions as permanently satisfied"
        variant="outline"
        className="max-w-md"
      >
        <PeriodFields data={data} clockId={clockId} />
        <DateField label="Date the applicant asked" name="requestedOn" today={data.today} />
        <DateField label="Date of the determination" name="determinedOn" today={data.today} />
        <TextField label="Facts that show the conditions are met for good" name="facts" required />
      </ActionForm>
    </>
  )
}
