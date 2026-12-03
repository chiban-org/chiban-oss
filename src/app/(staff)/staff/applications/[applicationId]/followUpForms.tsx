import { ActionForm } from '@/components/ActionForm'
import { AreaField, DateField, SelectField, TextField } from '@/components/staff/fields'
import type { FollowUpItem, FollowUpsPanelData } from '@/features/followUps/panelData'
import { recordFollowUpFilingAction, recordRestrictionAmendmentAction } from './followUpActions'

export function FilingForm({ data, item }: { data: FollowUpsPanelData; item: FollowUpItem }) {
  if (data.documents.length === 0) {
    return (
      <p>
        File the recorded document among this application&apos;s documents, then record it here.
      </p>
    )
  }
  const documents: readonly (readonly [string, string])[] = [
    ['', 'Choose the recorded document'],
    ...data.documents.map((d): readonly [string, string] => [d.id, d.label]),
  ]
  const asksRelease = data.releaseExpected && item.kind === 'restriction_certificate'
  return (
    <ActionForm
      action={recordFollowUpFilingAction}
      submitLabel="Record the filing"
      className="max-w-md"
    >
      <input type="hidden" name="applicationId" value={data.applicationId} />
      <input type="hidden" name="kind" value={item.kind} />
      <DateField label="Date filed" name="filedOn" today={data.today} />
      <TextField label="Book and page or instrument number" name="reference" required />
      <SelectField label="Recorded document" name="documentId" required options={documents} />
      {asksRelease ? (
        <>
          <TextField
            label="Date the release was filed"
            name="releaseFiledOn"
            type="date"
            required
          />
          <TextField label="Release reference" name="releaseReference" required />
        </>
      ) : null}
    </ActionForm>
  )
}

export function AmendmentForm({ data }: { data: FollowUpsPanelData }) {
  return (
    <ActionForm
      action={recordRestrictionAmendmentAction}
      submitLabel="Record the amended restriction"
      variant="outline"
      className="max-w-md"
    >
      <input type="hidden" name="applicationId" value={data.applicationId} />
      <DateField label="Date of the amendment" name="amendedOn" today={data.today} />
      <AreaField label="What changed" name="description" required />
    </ActionForm>
  )
}
