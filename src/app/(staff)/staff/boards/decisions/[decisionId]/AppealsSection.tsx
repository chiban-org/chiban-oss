import { ActionForm } from '@/components/ActionForm'
import { AppealGraph } from '@/components/appeals/AppealGraph'
import { SelectField, TextField } from '@/components/staff/fields'
import {
  appealStepOptions,
  appealStepResultLabel,
  linkedPlanningDecisionLabel,
  rehearingGrantedLabel,
} from '@/features/appeals/appealWords'
import type { DecisionView } from '@/features/decisions/decisionView'
import { AppealVoteFields } from '../../appeals/AppealVoteFields'
import { addAppealNodeAction } from '../../hearings/decisionActions'
import { LastApprovalCheck } from '../../hearings/LastApprovalCheck'

const STEP_ORDER = [
  'rehearing_motion',
  'rehearing_outcome',
  'court_petition',
  'board_appeal',
  'appeals_decision',
] as const

export function AppealsSection({ view, today }: { view: DecisionView; today: string }) {
  return (
    <section aria-labelledby="appeals">
      <h2 id="appeals">Appeals</h2>
      <AppealGraph nodes={view.graph} />
      <details>
        <summary>Record an appeal step</summary>
        <ActionForm action={addAppealNodeAction} submitLabel="Record" className="max-w-md">
          <SelectField
            label="Follows"
            name="parentId"
            options={view.nodeChoices.map((n): [string, string] => [n.id, n.label])}
          />
          <SelectField label="Step" name="kind" options={appealStepOptions(STEP_ORDER)} />
          <TextField
            label="Date"
            name="occurredOn"
            type="date"
            defaultValue={today}
            max={today}
            required
          />
          <SelectField
            label={appealStepResultLabel()}
            name="outcome"
            options={[
              ['', 'Not applicable'],
              ['granted', rehearingGrantedLabel()],
              ['denied', 'Denied'],
              ['approved', 'Approved'],
            ]}
          />
          <AppealVoteFields />
          <SelectField
            label={linkedPlanningDecisionLabel()}
            name="linked"
            options={[
              ['no', 'No'],
              ['yes', 'Yes'],
            ]}
          />
          <LastApprovalCheck offered={view.offerFinalApproval} />
        </ActionForm>
      </details>
    </section>
  )
}
