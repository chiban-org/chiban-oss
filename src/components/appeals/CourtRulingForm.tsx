import { ActionForm } from '@/components/ActionForm'
import { SelectField, TextField } from '@/components/staff/fields'
import type { PendingPetitions } from '@/features/appeals/pendingPetitions'
import type { ActionResult } from '@/server/actionRunner'

const RULINGS: readonly (readonly [string, string])[] = [
  ['affirmed', 'Affirmed'],
  ['reversed', 'Reversed'],
  ['remanded', 'Remanded'],
  ['dismissed', 'Dismissed'],
]

export function CourtRulingForms({
  court,
  today,
  action,
}: {
  court: PendingPetitions
  today: string
  action: (formData: FormData) => Promise<ActionResult>
}) {
  const documents: readonly (readonly [string, string])[] = [
    ['', 'No document'],
    ...court.documents.map((d): readonly [string, string] => [d.id, d.label]),
  ]
  return (
    <>
      {court.petitions.map((p) => (
        <div key={p.id}>
          <p>{p.text}</p>
          <ActionForm action={action} submitLabel="Record the court's ruling" className="max-w-md">
            <input type="hidden" name="petitionId" value={p.id} />
            <TextField
              label="Date of the ruling"
              name="ruledOn"
              type="date"
              defaultValue={today}
              max={today}
              required
            />
            <SelectField label="Ruling" name="outcome" required options={RULINGS} />
            <SelectField label="Court order" name="documentId" options={documents} />
          </ActionForm>
        </div>
      ))}
    </>
  )
}
