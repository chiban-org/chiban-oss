import { recordDeterminationAction } from '@/app/(staff)/staff/boards/determinationActions'
import { ActionForm } from '@/components/ActionForm'
import { AreaField, SelectField, TextField } from '@/components/staff/fields'
import type { DeterminationView } from '@/features/determinations/panelView'

const REASON_HINT =
  'Required when the answer differs from the map or does not apply. The map measures from the parcel, not the building site.'
const REFERENCE_HINT = 'Needed when the answer rests on another agency or office record.'
const SUPPLIER_HINT = 'Needed when the project is within the area.'

export function DeterminationForm({
  view,
  applicationId,
}: {
  view: DeterminationView
  applicationId: string
}) {
  const asksReason = view.answers.some(
    (a) => a.requires === 'reason' || a.requires === 'reason_unless_suggested',
  )
  const asksReference = view.answers.some((a) => a.requires === 'reference')
  const asksSupplier = view.answers.some((a) => a.requires === 'supplier')
  const form = (
    <ActionForm
      action={recordDeterminationAction}
      submitLabel="Record determination"
      className="max-w-md"
    >
      <input type="hidden" name="applicationId" value={applicationId} />
      <input type="hidden" name="determinationKey" value={view.key} />
      <SelectField
        label={view.label}
        name="determination"
        defaultValue={
          view.suggestion === null ? view.current.answer : (view.suggestion.answer ?? '')
        }
        required
        options={[
          ['', 'Choose a determination'],
          ...view.answers.map((a): [string, string] => [a.key, a.label]),
        ]}
      />
      {asksReason ? <AreaField label="Reason" name="reason" hint={REASON_HINT} /> : null}
      {asksReference ? (
        <TextField
          label="Reference"
          name="reference"
          defaultValue={view.current.reference}
          hint={REFERENCE_HINT}
        />
      ) : null}
      {asksSupplier ? (
        <SelectField
          label="Water supplier"
          name="supplierKey"
          defaultValue={view.current.supplierKey}
          hint={SUPPLIER_HINT}
          options={[
            ['', 'No supplier'],
            ...view.suppliers.map((s): [string, string] => [s.key, s.name]),
          ]}
        />
      ) : null}
    </ActionForm>
  )
  if (view.recordPrompt === null) return form
  return (
    <details>
      <summary>{view.recordPrompt}</summary>
      {form}
    </details>
  )
}
