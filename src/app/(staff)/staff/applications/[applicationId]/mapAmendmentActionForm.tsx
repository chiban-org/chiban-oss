import { ActionForm } from '@/components/ActionForm'
import { AreaField, SelectField, TextField } from '@/components/staff/fields'
import type { CouncilHearingLine } from '@/features/mapAmendments/councilPanelView'
import { recordLegislativeActionAction } from './mapAmendmentCouncilActions'

const RESULTS: readonly (readonly [string, string])[] = [
  ['adopted', 'Adopted'],
  ['adopted_with_conditions', 'Adopted with conditions'],
  ['denied', 'Denied'],
]

const PATHS: readonly (readonly [string, string])[] = [
  ['adopted_recommendation', 'Adopted the commission recommendation'],
  ['commission_record', 'Decided on the commission record'],
  ['own_hearing', 'Decided after its own hearing'],
]

const PLAN_FINDINGS: readonly (readonly [string, string])[] = [
  ['', 'No plan finding'],
  ['agrees_with_plan', 'Agrees with the comprehensive plan'],
  ['existing_zoning_inappropriate', 'The existing zoning is inappropriate'],
  ['major_changes_unanticipated', 'Major changes the plan did not anticipate'],
]

export function LegislativeActionForm({
  applicationId,
  hearings,
  today,
}: {
  applicationId: string
  hearings: readonly CouncilHearingLine[]
  today: string
}) {
  return (
    <ActionForm
      action={recordLegislativeActionAction}
      submitLabel="Record the legislative action"
      className="max-w-xl"
    >
      <input type="hidden" name="applicationId" value={applicationId} />
      <TextField
        label="Date of the final vote"
        name="votedOn"
        type="date"
        defaultValue={today}
        max={today}
        required
      />
      <SelectField label="Action" name="result" required options={RESULTS} />
      <SelectField label="How it decided" name="path" required options={PATHS} />
      <SelectField
        label="Council hearing"
        name="legislativeHearingId"
        options={[
          ['', 'No council hearing'],
          ...hearings.map((h): readonly [string, string] => [h.id, h.text]),
        ]}
      />
      <TextField label="Votes for" name="votesYes" type="number" min={0} required />
      <TextField label="Votes against" name="votesNo" type="number" min={0} required />
      <TextField label="Members of the body" name="bodySize" type="number" min={1} required />
      <AreaField label="Conditions" name="conditions" hint="One condition per line." />
      <AreaField label="Findings" name="findings" />
      <SelectField
        label="Finding on the comprehensive plan"
        name="planFinding"
        options={PLAN_FINDINGS}
      />
    </ActionForm>
  )
}
