import { ActionForm } from '@/components/ActionForm'
import { AreaField, CheckField, SelectField, TextField } from '@/components/staff/fields'
import type { CasePlanCitation } from '@/features/citations/citationPlan'
import {
  citationHearingNoticeAction,
  recordCitationHearingAction,
  scheduleCitationHearingAction,
} from '../citationHearingActions'
import { NOTICE_METHODS, ResidentInformedField } from './CitationForms'
import { Hidden } from './Section'

type Variant = 'default' | 'outline'

export function ScheduleCitationHearingForm({
  citationId,
  plan,
  variant,
}: {
  citationId: string
  plan: CasePlanCitation
  variant: Variant
}) {
  if (plan.meetings.length === 0) {
    return <p>Schedule a meeting of the code enforcement board first.</p>
  }
  return (
    <ActionForm
      action={scheduleCitationHearingAction}
      submitLabel="Schedule hearing"
      variant={variant}
    >
      <Hidden name="citationId" value={citationId} />
      <SelectField
        label="Meeting"
        name="meetingId"
        options={plan.meetings.map((m) => [m.id, m.label] as const)}
        required
      />
    </ActionForm>
  )
}

export function CitationHearingNoticeForm({
  hearingId,
  variant,
}: {
  hearingId: string
  variant: Variant
}) {
  return (
    <ActionForm
      action={citationHearingNoticeAction}
      submitLabel="Record hearing notice"
      variant={variant}
    >
      <Hidden name="hearingId" value={hearingId} />
      <TextField label="Date sent" name="sentOn" type="date" required />
      <SelectField label="How it was sent" name="method" options={NOTICE_METHODS} required />
      <ResidentInformedField />
    </ActionForm>
  )
}

export function RecordCitationHearingForm({
  hearingId,
  variant,
}: {
  hearingId: string
  variant: Variant
}) {
  return (
    <ActionForm action={recordCitationHearingAction} submitLabel="Record hearing" variant={variant}>
      <Hidden name="hearingId" value={hearingId} />
      <SelectField
        label="Did the person appear?"
        name="appeared"
        options={[
          ['yes', 'Yes'],
          ['no', 'No'],
        ]}
        required
      />
      <SelectField
        label="Outcome"
        name="outcome"
        options={[
          ['', 'Not applicable'],
          ['upheld', 'The citation is upheld'],
          ['dismissed', 'The citation is dismissed'],
        ]}
      />
      <CheckField
        name="continuanceDeclined"
        label="When the notice was late or missing: the person appeared and did not ask for a continuance."
      />
      <AreaField label="Findings of the board" name="findings" />
      <TextField label="Date of the order" name="orderIssuedOn" type="date" />
      <TextField label="Fine in dollars" name="fine" inputMode="decimal" />
      <AreaField label="Remedy ordered" name="remedyText" />
      <TextField label="Remedy due" name="remedyDueOn" type="date" />
      <TextField
        label="Fine if not remedied, in dollars"
        name="fineIfNotRemedied"
        inputMode="decimal"
      />
    </ActionForm>
  )
}
