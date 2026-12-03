import { ActionForm } from '@/components/ActionForm'
import { GroupFieldError } from '@/components/fieldErrors'
import { CheckField } from '@/components/staff/fields'
import type { MunicipalityChoices } from '@/features/boards/municipalityChoices'
import { applicationMunicipalitiesAction } from '../../boards/receiptActions'

export function MunicipalitiesForm({
  data,
}: {
  data: { applicationId: string; municipalities: MunicipalityChoices }
}) {
  const { municipalities } = data
  return (
    <ActionForm
      action={applicationMunicipalitiesAction}
      submitLabel="Record municipalities"
      className="max-w-md"
    >
      <input type="hidden" name="applicationId" value={data.applicationId} />
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Abutting municipalities</legend>
        {municipalities.options.map((o) => (
          <CheckField
            key={o.key}
            label={o.name}
            name="abuttingKeys"
            groupMember
            value={o.key}
            defaultChecked={municipalities.abutting.includes(o.key)}
          />
        ))}
        <GroupFieldError name="abuttingKeys" />
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Municipalities the project includes</legend>
        {municipalities.options.map((o) => (
          <CheckField
            key={o.key}
            label={o.name}
            name="includedKeys"
            groupMember
            value={o.key}
            defaultChecked={municipalities.included.includes(o.key)}
          />
        ))}
        <GroupFieldError name="includedKeys" />
      </fieldset>
    </ActionForm>
  )
}
