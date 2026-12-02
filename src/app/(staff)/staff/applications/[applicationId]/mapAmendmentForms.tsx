import { ActionForm } from '@/components/ActionForm'
import { AreaField, SelectField, TextField } from '@/components/staff/fields'
import type { MapAmendmentPanelData } from '@/features/mapAmendments/panelView'
import {
  forwardWithoutRecommendationAction,
  recordPropertyLocationAction,
  recordRecommendationAction,
} from './mapAmendmentActions'

const RESULTS: readonly (readonly [string, string])[] = [
  ['approve', 'Approve'],
  ['approve_with_conditions', 'Approve with conditions'],
  ['disapprove', 'Disapprove'],
  ['tie', 'Tie vote'],
]

const PLAN_FINDINGS: readonly (readonly [string, string])[] = [
  ['', 'No plan finding (disapproval or tie)'],
  ['agrees_with_plan', 'Agrees with the comprehensive plan'],
  ['existing_zoning_inappropriate', 'The existing zoning is inappropriate'],
  ['major_changes_unanticipated', 'Major changes the plan did not anticipate'],
]

export function RecommendationForm({ data }: { data: MapAmendmentPanelData }) {
  if (data.hearings.length === 0) {
    return <p>Record the commission hearing as held, then record its recommendation here.</p>
  }
  return (
    <ActionForm
      action={recordRecommendationAction}
      submitLabel="Record the recommendation"
      className="max-w-xl"
    >
      <input type="hidden" name="applicationId" value={data.applicationId} />
      <SelectField label="Recommendation" name="result" required options={RESULTS} />
      <SelectField
        label="Hearing"
        name="hearingId"
        required
        options={data.hearings.map((h): readonly [string, string] => [h.id, h.text])}
      />
      <SelectField
        label="Meeting of the vote"
        name="meetingId"
        hint="Leave this on the hearing meeting unless the commission voted at a later meeting."
        options={[
          ['', 'The hearing meeting'],
          ...data.meetings.map((m): readonly [string, string] => [m.id, m.text]),
        ]}
      />
      <TextField
        label="Date of the vote"
        name="votedOn"
        type="date"
        defaultValue={data.today}
        max={data.today}
        required
      />
      <AreaField
        label="Votes"
        name="votes"
        hint='One member per line, like "Pat Rowe: for".'
        required
      />
      <AreaField label="Conditions" name="conditions" hint="One condition per line." />
      <AreaField label="Findings of fact" name="findings" />
      <SelectField
        label="Finding on the comprehensive plan"
        name="planFinding"
        options={PLAN_FINDINGS}
      />
      <AreaField label="Summary of the evidence and testimony" name="evidenceSummary" />
    </ActionForm>
  )
}

export function ForwardForm({ applicationId }: { applicationId: string }) {
  return (
    <ActionForm
      action={forwardWithoutRecommendationAction}
      submitLabel="Send forward without a recommendation"
      submitNote="The commission time has run out. The case goes to the legislative body without a recommendation."
    >
      <input type="hidden" name="applicationId" value={applicationId} />
    </ActionForm>
  )
}

export function PropertyLocationForm({ applicationId }: { applicationId: string }) {
  return (
    <ActionForm
      action={recordPropertyLocationAction}
      submitLabel="Record the property location"
      className="max-w-xl"
    >
      <input type="hidden" name="applicationId" value={applicationId} />
      <TextField
        label="Geographic description"
        name="geographicDescription"
        hint="Leave blank to use the site address."
      />
      <TextField label="Cross streets" name="crossStreets" required />
      <label className="flex items-center gap-2">
        <input type="checkbox" name="atIntersection" value="on" />
        The property is at the intersection of these streets
      </label>
    </ActionForm>
  )
}
