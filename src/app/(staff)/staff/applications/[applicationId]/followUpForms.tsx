import { ActionForm } from '@/components/ActionForm'
import { AreaField, DateField, SelectField, TextField } from '@/components/staff/fields'
import type { FollowUpItem, FollowUpsPanelData } from '@/features/followUps/panelData'
import { formatCents } from '@/lib/money'
import {
  recordCertificateReleaseAction,
  recordFollowUpFilingAction,
  recordRestrictionAmendmentAction,
  refundRestrictionFeesAction,
} from './followUpActions'

function documentChoices(data: FollowUpsPanelData): readonly (readonly [string, string])[] {
  return [
    ['', 'Choose the recorded document'],
    ...data.documents.map((d): readonly [string, string] => [d.id, d.label]),
  ]
}

function NoDocuments() {
  return (
    <p>File the recorded document among this application&apos;s documents, then record it here.</p>
  )
}

export function FilingForm({ data, item }: { data: FollowUpsPanelData; item: FollowUpItem }) {
  if (data.documents.length === 0) return <NoDocuments />
  const documents = documentChoices(data)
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

export function ReleaseForm({ data }: { data: FollowUpsPanelData }) {
  if (data.documents.length === 0) return <NoDocuments />
  return (
    <ActionForm
      action={recordCertificateReleaseAction}
      submitLabel="Record the release of the certificate"
      variant="outline"
      className="max-w-md"
    >
      <input type="hidden" name="applicationId" value={data.applicationId} />
      <DateField label="Date the release was filed" name="releasedOn" today={data.today} />
      <TextField label="Release book and page or instrument number" name="reference" required />
      <SelectField
        label="Recorded release"
        name="documentId"
        required
        options={documentChoices(data)}
      />
    </ActionForm>
  )
}

export function RefundForm({ data, cents }: { data: FollowUpsPanelData; cents: number }) {
  return (
    <ActionForm
      action={refundRestrictionFeesAction}
      submitLabel="Refund the clerk's fee"
      confirm={{
        title: "Refund the clerk's fee?",
        body: `${formatCents(cents)} paid toward the clerk's filing and completion charges is refunded, and those charges are taken off this application. Other fees on the same receipts stay paid. This cannot be undone.`,
        confirmLabel: 'Refund',
      }}
    >
      <input type="hidden" name="applicationId" value={data.applicationId} />
    </ActionForm>
  )
}
