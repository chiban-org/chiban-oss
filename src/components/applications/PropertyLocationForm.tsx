import { ActionForm } from '@/components/ActionForm'
import { TextField } from '@/components/staff/fields'
import type { ActionResult } from '@/server/actionRunner'

export function PropertyLocationForm({
  applicationId,
  locationText,
  canRecord,
  action,
}: {
  applicationId: string
  locationText: string | null
  canRecord: boolean
  action: (formData: FormData) => Promise<ActionResult>
}) {
  return (
    <>
      <p>
        {locationText === null
          ? 'No property location is recorded for the notices yet.'
          : `Property location for the notices: ${locationText}.`}
      </p>
      {canRecord ? (
        <ActionForm action={action} submitLabel="Record the property location" className="max-w-xl">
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
      ) : null}
    </>
  )
}
