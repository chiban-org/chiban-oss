'use client'

import { type FieldErrors, FieldGroup, Input } from '@/components/config/primitives'
import type { TownRuleSettingBody } from '@/features/config/kinds'
import type { NamedChoice } from '@/features/config/referenceChoices'

interface Props {
  body: TownRuleSettingBody
  onChange: (next: TownRuleSettingBody) => void
  errors: FieldErrors
  applicationTypes: NamedChoice[]
  unit: string | null
  disabled: boolean
}

function withTypeValue(
  body: TownRuleSettingBody,
  typeKey: string,
  raw: string,
): TownRuleSettingBody {
  const { byApplicationType, ...rest } = body
  const next = new Map(Object.entries(byApplicationType ?? {}))
  if (raw === '') next.delete(typeKey)
  else next.set(typeKey, Number(raw))
  return next.size === 0 ? rest : { ...rest, byApplicationType: Object.fromEntries(next) }
}

export function TownRuleTypeValues({
  body,
  onChange,
  errors,
  applicationTypes,
  unit,
  disabled,
}: Props) {
  const byType = new Map(Object.entries(body.byApplicationType ?? {}))
  return (
    <FieldGroup name="byApplicationType" label="Value for an application type" errors={errors}>
      <p className="m-0 mb-3 text-sm text-muted-foreground">
        Leave a type empty to use the town's value above.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {applicationTypes.map((type) => (
          <Input
            key={type.key}
            label={unit === null ? type.label : `${type.label}, in ${unit}`}
            type="number"
            step={1}
            disabled={disabled}
            value={byType.get(type.key) ?? ''}
            onChange={(e) => onChange(withTypeValue(body, type.key, e.target.value))}
          />
        ))}
      </div>
    </FieldGroup>
  )
}
