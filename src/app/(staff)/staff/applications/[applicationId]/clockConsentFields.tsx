import {
  createStaffUploadIntentAction,
  finalizeStaffUploadAction,
} from '@/app/(staff)/staff/records/uploadActions'
import { ApplicationFileUploader } from '@/components/documents/ApplicationFileUploader'
import { SelectField } from '@/components/staff/fields'
import type { DocumentChoice } from '@/features/clocks/consentDocuments'

export function WaiverConsentUpload({ applicationId }: { applicationId: string }) {
  return (
    <>
      <p className="text-sm">
        A waiver of this clock needs the applicant&apos;s written consent. Upload the signed
        consent, then choose it in the form.
      </p>
      <ApplicationFileUploader
        applicationId={applicationId}
        fileLabel="Upload the written consent"
        actions={{
          createIntent: createStaffUploadIntentAction,
          finalize: finalizeStaffUploadAction,
        }}
      />
    </>
  )
}

export function WaiverConsentPicker({ documents }: { documents: readonly DocumentChoice[] }) {
  return (
    <SelectField
      label="The applicant's written consent (for a waiver)"
      name="evidenceDocumentId"
      defaultValue=""
      options={[
        ['', 'Choose an uploaded file'],
        ...documents.map((d): [string, string] => [d.id, d.label]),
      ]}
    />
  )
}
