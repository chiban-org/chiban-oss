import {
  createStaffUploadIntentAction,
  finalizeStaffUploadAction,
} from '@/app/(staff)/staff/records/uploadActions'
import { ActionForm } from '@/components/ActionForm'
import { ApplicationFileUploader } from '@/components/documents/ApplicationFileUploader'
import { GroupFieldError } from '@/components/fieldErrors'
import { NEW_TAB } from '@/components/newTab'
import { NoticeChecklist } from '@/components/notices/NoticeChecklist'
import { CheckField, SelectField, TextField } from '@/components/staff/fields'
import type { HearingView } from '@/features/hearings/views'
import type { NoticeWork } from '@/features/notices/noticeWork'
import { proofMethodLabelWith } from '@/features/notices/proofMethods'
import { attestSignContinuityAction, recordProofAction } from '../actions'

export function ProofForm({ view, today }: { view: NoticeWork; today: string }) {
  return (
    <details id="record-proof">
      <summary>Record proof of notice</summary>
      <ApplicationFileUploader
        applicationId={view.applicationId}
        fileLabel="Upload a certificate or receipt"
        actions={{
          createIntent: createStaffUploadIntentAction,
          finalize: finalizeStaffUploadAction,
        }}
      />
      <ActionForm action={recordProofAction} submitLabel="Record proof" className="max-w-xl">
        <fieldset className="space-y-2 rounded-md border p-3">
          <legend className="px-1 text-sm font-medium">Notice items this proof covers</legend>
          {view.itemChoices.map((c) => (
            <CheckField key={c.id} label={c.label} name="itemIds" value={c.id} groupMember />
          ))}
          <GroupFieldError name="itemIds" />
        </fieldset>
        <SelectField
          label="Proof"
          name="method"
          options={view.proofMethods.map((m): [string, string] => [
            m,
            proofMethodLabelWith(view.proofMethodLabels, m),
          ])}
        />
        {view.offersAdditionalNotice ? (
          <CheckField
            label="An additional notice: keep the proof already recorded"
            name="additional"
            value="yes"
          />
        ) : null}
        <TextField
          label="Tracking number"
          name="reference"
          hint="Needed for certified mail and other carriers."
        />
        <TextField
          label="Date of mailing, posting, or publication"
          name="effectiveOn"
          type="date"
          defaultValue={today}
          required
        />
        <SelectField
          label="Certificate or receipt"
          name="documentId"
          defaultValue=""
          required
          options={[
            ['', 'Choose an uploaded file'],
            ...view.documentChoices.map((d): [string, string] => [d.id, d.label]),
          ]}
        />
      </ActionForm>
    </details>
  )
}

export function SignContinuityForms({ view, today }: { view: NoticeWork; today: string }) {
  return (
    <>
      {view.signAttestations.map((sign) => (
        <ActionForm
          key={sign.proofId}
          action={attestSignContinuityAction}
          submitLabel="Record that the sign stayed up"
          className="max-w-xl"
        >
          <input type="hidden" name="proofId" value={sign.proofId} />
          <TextField
            label={`Sign stayed up through the hearing (${sign.label})`}
            name="attestedOn"
            type="date"
            defaultValue={today}
            required
          />
        </ActionForm>
      ))}
    </>
  )
}

export function NoticeSection({ view, today }: { view: HearingView; today: string }) {
  return (
    <section aria-labelledby="notice">
      <h2 id="notice">Notice</h2>
      <NoticeChecklist
        items={view.checklist}
        noticedOn={view.noticedOn}
        noneRequired={view.noticesNotRequired}
      />
      <p>
        <a {...NEW_TAB} href={`/staff/boards/hearings/${view.hearingId}/letters`}>
          Print the notice letters
        </a>
      </p>
      {view.status === 'scheduled' ? <ProofForm view={view} today={today} /> : null}
      <SignContinuityForms view={view} today={today} />
    </section>
  )
}
